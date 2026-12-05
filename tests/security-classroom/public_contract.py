"""Validate the closed-world OpenAPI response schemas."""

from datetime import datetime
from pathlib import Path
from urllib.parse import urlsplit

import yaml

KEYWORDS = {
    "$ref", "description", "examples", "type", "additionalProperties", "required", "properties",
    "anyOf", "const", "enum", "format", "minLength", "maxLength", "items", "minItems", "maxItems",
}


class PublicContract:
    def __init__(self, directory):
        self.schemas = {
            path.name: yaml.safe_load(path.read_text())
            for path in Path(directory).glob("*.yaml")
        }

    def problems(self, value, name):
        return list(self._problems(value, self.schemas[name + ".yaml"], "$"))

    def _problems(self, value, schema, location):
        unknown = set(schema) - KEYWORDS
        if unknown:
            raise ValueError("Unsupported response schema keyword")
        if "$ref" in schema:
            yield from self._problems(value, self.schemas[schema["$ref"].removeprefix("./")], location)
            return
        if "anyOf" in schema:
            if all(list(self._problems(value, item, location)) for item in schema["anyOf"]):
                yield location + " does not match any allowed shape"
            return
        types = {"object": dict, "array": list, "string": str, "null": type(None)}
        kind = schema.get("type")
        if kind and not isinstance(value, types[kind]):
            yield location + " has the wrong type"
            return
        if ("const" in schema and value != schema["const"]) or ("enum" in schema and value not in schema["enum"]):
            yield location + " is outside the allowed values"
        if kind == "object":
            declared = schema.get("properties", {})
            for name in schema.get("required", []):
                if name not in value:
                    yield f"{location}.{name} is required"
            if schema.get("additionalProperties") is False and value.keys() - declared.keys():
                yield location + " contains undeclared fields"
            for name in sorted(value.keys() & declared.keys()):
                yield from self._problems(value[name], declared[name], f"{location}.{name}")
        if kind == "array":
            if len(value) < schema.get("minItems", 0):
                yield location + " has too few items"
            if len(value) > schema.get("maxItems", len(value)):
                yield location + " has too many items"
            for index, item in enumerate(value):
                yield from self._problems(item, schema["items"], f"{location}[{index}]")
        if kind == "string":
            if not schema.get("minLength", 0) <= len(value) <= schema.get("maxLength", len(value)):
                yield location + " has the wrong length"
            style = schema.get("format")
            if style == "uri":
                try:
                    uri = urlsplit(value)
                    valid = uri.scheme == "https" and bool(uri.hostname) and not uri.username and not uri.password
                except ValueError:
                    valid = False
                if not valid:
                    yield location + " is not an absolute HTTPS URL"
            elif style == "date-time":
                try:
                    valid = "T" in value and datetime.fromisoformat(value.replace("Z", "+00:00")).tzinfo is not None
                except ValueError:
                    valid = False
                if not valid:
                    yield location + " is not a date-time with a time zone"
            elif style:
                raise ValueError("Unsupported response schema format")
