const cell = value => String(value ?? '').replaceAll('|', '\\|').replace(/\r?\n/g, ' ');

export function markdownReport(report) {
  const validated = report.responsePairsValidated ?? report.matrix.reduce((sum, row) => sum + row.testedStatuses.length, 0);
  const declared = report.declaredResponsePairs ?? report.matrix.reduce((sum, row) => sum + row.declaredStatuses.length, 0);
  const failures = report.groups.filter(group => !group.pass);
  return `# Functional HTTP contract\n\nVerdict: **${report.pass ? 'PASS' : 'FAIL'}**.\n\n`
    + `Operations with success: ${report.successCovered}/${report.operations}. HTTP calls (including polls): ${report.cases.length}. Validated operation/status pairs: ${validated}/${declared}.\n\n`
    + '## Failures\n\n'
    + (failures.length ? '| Group | Failure |\n| --- | --- |\n' + failures.map(row => `| ${cell(row.name)} | ${cell(row.failure)} |`).join('\n') : 'None.')
    + '\n\n## Missing response pairs\n\n'
    + (report.missingResponses?.length ? report.missingResponses.map(x => `- ${cell(x.operationId)}: ${x.status}`).join('\n') : 'None.')
    + '\n\n## Operation coverage\n\n| Operation | Validated HTTP statuses | Declared HTTP statuses | Success |\n| --- | --- | --- | --- |\n'
    + report.matrix.map(row => `| ${cell(row.operationId)} | ${cell(row.testedStatuses.join(', '))} | ${cell(row.declaredStatuses.join(', '))} | ${row.successful ? 'yes' : 'missing'} |`).join('\n')
    + '\n\nCore/Worker/PostgreSQL/S3/HTTPS are real test services. AI inference and email delivery use controlled fixtures. This is not model quality or production deployment verification.\n';
}
