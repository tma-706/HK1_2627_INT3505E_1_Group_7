"""Measure the design contract. Run with Python 3 and PyYAML."""

from collections import Counter, defaultdict
from functools import cache
from itertools import combinations
import json
from pathlib import Path
import re
from urllib.parse import unquote

import yaml

ROOT = Path(__file__).resolve().parents[1] / 'api/core/v1'
ENTRY = ROOT / 'openapi.yaml'
METHODS = {'get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'}
VENDOR = re.compile(
    r'\b(?:aws|amazon s3|s3|minio|postgres(?:ql)?|prisma|typeorm|sequelize|'
    r'dynamodb|redis|cognito|bedrock|ses|sqs|nginx|localstack|sql)\b|'
    r'x-amz-[\w-]+|\b(?:bucketName|storageKey|objectKey|modelId)\b', re.I
)
NON_CONTRACT_DATA = {'example', 'examples', 'x-use-cases'}


@cache
def load(file):
    return yaml.safe_load(file.read_text(encoding='utf-8-sig'))


def resolve(file, ref):
    name, _, pointer = ref.partition('#')
    target = (file.parent / unquote(name)).resolve() if name else file
    if not target.is_relative_to(ROOT):
        raise ValueError(f'Reference outside contract: {file}: {ref}')
    node = load(target)
    if pointer:
        for key in unquote(pointer).removeprefix('/').split('/'):
            key = key.replace('~1', '/').replace('~0', '~')
            node = node[int(key)] if isinstance(node, list) else node[key]
    return target, pointer, node


def inspect(node, file, seen, refs, markers):
    if isinstance(node, dict):
        for key, value in node.items():
            if key == '$ref':
                target, pointer, child = resolve(file, value)
                address = (target, pointer)
                refs.add(address)
                if address not in seen:
                    seen.add(address)
                    inspect(child, target, seen, refs, markers)
            elif key not in NON_CONTRACT_DATA:
                markers.update(match.group() for match in VENDOR.finditer(str(key)))
                inspect(value, file, seen, refs, markers)
    elif isinstance(node, list):
        for value in node:
            inspect(value, file, seen, refs, markers)
    elif isinstance(node, str):
        markers.update(match.group() for match in VENDOR.finditer(node))


def deref(file, node):
    seen = set()
    while '$ref' in node:
        file, pointer, node = resolve(file, node['$ref'])
        address = (file, pointer)
        if address in seen:
            raise ValueError(f'Circular reference: {file}#{pointer}')
        seen.add(address)
    return file, node


def nonblank(value):
    return isinstance(value, str) and bool(value.strip())


def main():
    spec = load(ENTRY)
    # Validate the locations of every local reference reachable from the root.
    all_refs = set()
    inspect(spec, ENTRY, set(), all_refs, set())
    paths = {route: deref(ENTRY, node) for route, node in spec['paths'].items()}
    operations = [
        (route, method, file, item, op)
        for route, (file, item) in paths.items()
        for method, op in item.items() if method in METHODS
    ]
    groups = Counter(file.stem for _, _, file, _, _ in operations)
    identifiers = Counter(op.get('operationId') for _, _, _, _, op in operations)
    tags = {tag['name'] for tag in spec['tags'] if nonblank(tag.get('description'))}
    counts = Counter()
    schema_users = defaultdict(set)
    schema_groups = defaultdict(set)
    cross_group_refs = set()
    location_sources = defaultdict(list)
    keyword_hits = {}
    uc_users = defaultdict(set)
    prefix = spec['servers'][0]['url'].rstrip('/')
    location_pattern = re.compile(rf'({re.escape(prefix)}/[\w/{{}}/-]+)')

    for route, method, file, item, op in operations:
        operation = f'{method.upper()} {route}'
        operation_id = op.get('operationId')
        valid_metadata = (
            nonblank(operation_id) and identifiers[operation_id] == 1
            and all(nonblank(op.get(field)) for field in ('summary', 'description'))
            and bool(op.get('tags')) and set(op['tags']) <= tags
        )
        counts['complete_metadata'] += valid_metadata
        for use_case in set(op.get('x-use-cases', [])):
            uc_users[use_case].add(operation)
        counts['multi_uc_operations'] += len(set(op.get('x-use-cases', []))) >= 2
        counts['has_uc'] += bool(op.get('x-use-cases'))
        counts['server_overrides'] += 'servers' in op or 'servers' in item

        refs, markers, seen = set(), set(), set()
        inspect(item.get('parameters', []), file, seen, refs, markers)
        inspect(op, file, seen, refs, markers)
        if markers:
            keyword_hits[operation] = sorted(markers)
        for target, pointer in refs:
            if target.parent == ROOT / 'paths' and target != file:
                cross_group_refs.add((file.stem, target.stem))
            if target.parent == ROOT / 'components/schemas' and not pointer:
                schema_users[target.stem].add(operation)
                schema_groups[target.stem].add(file.stem)

        has_links = False
        problem_only = True
        has_errors = False
        for code, response in op['responses'].items():
            response_file, response = deref(file, response)
            has_links |= bool(response.get('links'))
            if re.fullmatch(r'[45](?:\d{2}|XX)', str(code)):
                has_errors = True
                counts['declared_error_responses'] += 1
                is_problem = set(response.get('content', {})) == {'application/problem+json'}
                counts['problem_error_responses'] += is_problem
                problem_only &= is_problem
            if not str(code).startswith('2'):
                continue
            for name, header in response.get('headers', {}).items():
                if name.lower() != 'location':
                    continue
                _, header = deref(response_file, header)
                location_sources[operation].extend(location_pattern.findall(header.get('description', '')))
        counts['operations_with_links'] += has_links
        counts['operations_with_only_problem_errors'] += has_errors and problem_only

    get_routes = {
        prefix + route: (item['get'].get('operationId'), file.stem)
        for route, (file, item) in paths.items() if 'get' in item
    }
    counts['location_operations'] = len(location_sources)
    counts['location_operations_with_get'] = sum(
        any(uri in get_routes for uri in uris) for uris in location_sources.values()
    )
    navigation = {
        op: {uri: get_routes.get(uri) for uri in uris}
        for op, uris in location_sources.items()
    }
    cross_group_navigation = [
        f'{method.upper()} {route}'
        for route, method, file, _, _ in operations
        if any(target and target[1] != file.stem
               for target in navigation.get(f'{method.upper()} {route}', {}).values())
    ]
    declared_schemas = {
        resolve(ENTRY, node['$ref'])[0].stem
        for node in spec['components']['schemas'].values()
    }
    domain_only_pairs = {
        pair for schema, group_names in schema_groups.items() if schema != 'Problem'
        for pair in combinations(sorted(group_names), 2)
    }

    print(json.dumps({
        'contract': {'openapi': spec['openapi'], 'version': spec['info']['version'],
                     'paths': len(paths), 'operations': len(operations),
                     'distinct_ref_targets': len(all_refs), 'groups': dict(sorted(groups.items()))},
        'counts': dict(counts),
        'technology_keyword_pattern': VENDOR.pattern,
        'cross_path_group_refs': sorted(cross_group_refs),
        'domain_schema_group_pairs': sorted(domain_only_pairs),
        'schema_component_files': len(list((ROOT / 'components/schemas').glob('*.yaml'))),
        'schemas_registered_in_root': len(declared_schemas),
        'schemas_referenced_by_operations': len(schema_users),
        'schemas_reused_by_operations': {key: len(value) for key, value in sorted(schema_users.items())
                                        if len(value) >= 2},
        'schemas_shared_across_groups': {key: sorted(value) for key, value in sorted(schema_groups.items())
                                        if len(value) >= 2},
        'referenced_schemas_not_registered': sorted(set(schema_users) - declared_schemas),
        'use_cases': sorted(uc_users),
        'technology_keyword_hits': keyword_hits,
        'upload_contract_operations': {
            name: sorted(schema_users[name]) for name in ('UploadGrant', 'UploadConfirmation')
        },
        'location_targets': navigation,
        'location_operations_with_cross_group_get': sorted(cross_group_navigation),
    }, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
