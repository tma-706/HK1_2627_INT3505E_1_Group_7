const port = Number(process.env.PORT ?? 4010);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');

const maintenance = process.env.LF_CORE_MAINTENANCE;
if (maintenance === '1') {
  const { startMaintenance } = await import('./maintenance-http.js');
  startMaintenance(port);
} else if (maintenance === undefined || maintenance === '0') {
  const { startApi } = await import('./api-service.js');
  await startApi(port);
} else {
  throw new Error('LF_CORE_MAINTENANCE must be 0 or 1');
}

export {};
