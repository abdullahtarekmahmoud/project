import test from 'node:test';import assert from 'node:assert/strict';import os from 'node:os';import path from 'node:path';import fs from 'node:fs';
import{validatePatchPaths}from'../patch-validator.js';import{redactSecrets,scanSecrets}from'../security-scanner.js';import{indexRepository}from'../repository-indexer.js';import{getDiagnostics}from'../diagnostics.js';
test('patch validation rejects traversal and duplicates',()=>{assert.equal(validatePatchPaths(['src/a.ts']).valid,true);assert.equal(validatePatchPaths(['../x']).valid,false);assert.equal(validatePatchPaths(['/etc/passwd']).valid,false);assert.equal(validatePatchPaths(['a','a']).valid,false);});
test('secret scan redacts detected values',()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'fresnel-secret-'));try{fs.writeFileSync(path.join(root,'.env'),'GITHUB_TOKEN=ghp_123456789012345678901234567890');const r=scanSecrets(root);assert.equal(r.findings.length,1);assert.equal(JSON.stringify(r).includes('ghp_'),false);assert.match(redactSecrets('ghp_123456789012345678901234567890'),/REDACTED/);}finally{fs.rmSync(root,{recursive:true,force:true});}});
test('indexer skips dependencies and identifies manifests',()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'fresnel-index-'));try{fs.mkdirSync(path.join(root,'node_modules'));fs.writeFileSync(path.join(root,'package.json'),'{}');fs.writeFileSync(path.join(root,'node_modules','ignored.js'),'');const r=indexRepository(root);assert.equal(r.fileCount,1);assert.deepEqual(r.manifests,['package.json']);}finally{fs.rmSync(root,{recursive:true,force:true});}});
test('diagnostics exposes runtime facts but not environment',()=>{const r=getDiagnostics();assert.equal(r.app,'Fresnel');assert.equal(typeof r.uptimeSeconds,'number');assert.equal(Object.hasOwn(r,'env'),false);});

import {fetchPublicUrlWithSafeRedirects} from '../live-url-probe.js';

test('safe URL fetch validates every redirect destination before requesting it', async () => {
  const requested = [];
  const validated = [];
  const fakeFetch = async (url) => {
    requested.push(url);
    if (url === 'https://public.example/start') {
      return { status: 302, headers: { get: () => 'https://public.example/next' } };
    }
    return { status: 200, headers: { get: () => null } };
  };
  const validate = async (url) => {
    validated.push(url);
    if (url.includes('127.0.0.1')) throw new Error('private target blocked');
    return { url, isDemoTarget: false };
  };
  const result = await fetchPublicUrlWithSafeRedirects('https://public.example/start', {
    fetchImpl: fakeFetch,
    validateUrl: validate
  });
  assert.deepEqual(requested, ['https://public.example/start', 'https://public.example/next']);
  assert.deepEqual(validated, requested);
  assert.equal(result.finalUrl, 'https://public.example/next');
});

test('safe URL fetch blocks a private redirect before making the second request', async () => {
  const requested = [];
  const fakeFetch = async (url) => {
    requested.push(url);
    return { status: 302, headers: { get: () => 'http://127.0.0.1/admin' } };
  };
  await assert.rejects(
    fetchPublicUrlWithSafeRedirects('https://public.example/start', {
      fetchImpl: fakeFetch,
      validateUrl: async (url) => {
        if (url.includes('127.0.0.1')) throw new Error('private target blocked');
        return { url, isDemoTarget: false };
      }
    }),
    /private target blocked/
  );
  assert.deepEqual(requested, ['https://public.example/start']);
});

test('safe URL fetch rejects redirect loops and excessive redirects', async () => {
  await assert.rejects(
    fetchPublicUrlWithSafeRedirects('https://public.example/a', {
      fetchImpl: async () => ({ status: 302, headers: { get: () => '/a' } }),
      validateUrl: async (url) => ({ url, isDemoTarget: false })
    }),
    /Redirect loop/
  );
});

import {isPrivateOrLoopbackHostOrIp} from '../live-url-probe.js';

test('public URL guard blocks reserved IPv4 and non-global IPv6 ranges', () => {
  for (const address of [
    '192.0.2.10', '198.18.0.1', '198.51.100.4', '203.0.113.7',
    '224.0.0.1', '240.0.0.1', '2001:db8::1', '2001:0::1', '2001:2::1', 'ff02::1', 'fe80::1'
  ]) {
    assert.equal(isPrivateOrLoopbackHostOrIp(address), true, address);
  }
  assert.equal(isPrivateOrLoopbackHostOrIp('8.8.8.8'), false);
  assert.equal(isPrivateOrLoopbackHostOrIp('2606:4700:4700::1111'), false);
});
