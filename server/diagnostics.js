import os from 'node:os';
import process from 'node:process';
export function getDiagnostics({ version = 'unknown', startedAt = Date.now() } = {}) {
 return { app:'Fresnel', version, platform:process.platform, arch:process.arch, node:process.version, uptimeSeconds:Math.floor(process.uptime()), memory:process.memoryUsage(), system:{release:os.release(),totalMemory:os.totalmem(),freeMemory:os.freemem(),cpus:os.cpus().length}, generatedAt:new Date().toISOString(), processStartedAt:new Date(startedAt).toISOString() };
}
