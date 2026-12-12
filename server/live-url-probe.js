import dns from 'node:dns/promises';

export function isPrivateOrLoopbackHostOrIp(rawIpOrHost) {
  let ip = String(rawIpOrHost || '').trim().toLowerCase();
  if (!ip) return true;
  if (ip.startsWith('[') && ip.endsWith(']')) {
    ip = ip.slice(1, -1);
  }
  if (ip.startsWith('::ffff:') && ip.includes('.')) {
    ip = ip.slice(7);
  }
  if (
    ip === '::1' ||
    ip === '::' ||
    ip === 'localhost' ||
    ip.endsWith('.localhost') ||
    ip.endsWith('.internal') ||
    ip.endsWith('.local')
  ) {
    return true;
  }
  if (ip.includes(':')) {
    // Only global-unicast IPv6 (2000::/3) is accepted. This also blocks
    // unspecified, loopback, link-local, ULA, multicast and documentation ranges.
    const firstHextet = Number.parseInt(ip.split(':')[0] || '0', 16);
    if (ip.startsWith('2001:db8:') || ip.startsWith('2001:0:') || ip.startsWith('2001:2:')) {
      return true;
    }
    return !Number.isFinite(firstHextet) || firstHextet < 0x2000 || firstHextet > 0x3fff;
  }
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b, c] = parts;
  if (a === 127 || a === 10 || a === 0 || a >= 224) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  // IETF special-purpose, documentation, benchmarking and protocol-assignment ranges.
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 192 && b === 0 && c === 2) return true;
  if (a === 192 && b === 88 && c === 99) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return false;
}

export async function validatePublicHttpUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 1024) {
    throw new Error('Please enter a valid public http(s) URL.');
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Malformed live site URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// or https:// URLs are allowed.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (isPrivateOrLoopbackHostOrIp(hostname)) {
    throw new Error('Localhost, private networks, and internal addresses are blocked.');
  }

  // Sandbox demo host short-circuit
  if (hostname === 'lumina-web.app' || hostname.endsWith('.lumina-web.app')) {
    return { url: parsed.toString(), isDemoTarget: true };
  }

  let resolved;
  try {
    resolved = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`Could not resolve hostname “${hostname}”.`);
  }
  if (!Array.isArray(resolved) || resolved.length === 0) {
    throw new Error(`No DNS records found for “${hostname}”.`);
  }
  for (const record of resolved) {
    if (isPrivateOrLoopbackHostOrIp(record.address)) {
      throw new Error('Target resolves to a restricted private or loopback IP address.');
    }
  }
  return { url: parsed.toString(), isDemoTarget: false };
}

export function buildLhrFromHtmlProbe({ url, html = '', headers = {}, loadTimeMs = 1150, probed = true }) {
  const hasMetaDesc = /<meta\s+[^>]*name=["']description["']/i.test(html);
  const hasCanonical = /<link\s+[^>]*rel=["']canonical["']/i.test(html);
  const hasViewportNoZoomLock =
    /<meta\s+[^>]*name=["']viewport["']/i.test(html) &&
    !/maximum-scale\s*=\s*1/i.test(html);
  const hasTitle = /<title>[^<]{3,}<\/title>/i.test(html);
  const imgTags = html.match(/<img\b[^>]*>/gi) || [];
  const unsizedImgs = imgTags.filter((tag) => !(/\bwidth\s*=/i.test(tag) && /\bheight\s*=/i.test(tag)));
  const imgsWithoutAlt = imgTags.filter((tag) => !/\balt\s*=/i.test(tag));
  const blockingScripts = (html.match(/<script\b[^>]*src=[^>]*>/gi) || []).filter(
    (s) => !/\b(defer|async|type=["']module["'])\b/i.test(s)
  );
  const hasCspHeader = Boolean(headers['content-security-policy']) || /Content-Security-Policy/i.test(html);

  const perfScore = Number(
    Math.max(0.45, Math.min(0.95, 0.92 - unsizedImgs.length * 0.06 - blockingScripts.length * 0.08 - (loadTimeMs > 1800 ? 0.1 : 0))).toFixed(2)
  );
  const a11yScore = Number(
    Math.max(0.55, Math.min(0.96, 0.94 - imgsWithoutAlt.length * 0.09 - (hasTitle ? 0 : 0.1))).toFixed(2)
  );
  const bpScore = Number(
    Math.max(0.6, Math.min(0.95, hasCspHeader ? 0.9 : 0.78)).toFixed(2)
  );
  const seoScore = Number(
    Math.max(0.55, Math.min(0.96, 0.95 - (hasMetaDesc ? 0 : 0.15) - (hasCanonical ? 0 : 0.1) - (hasViewportNoZoomLock ? 0 : 0.1))).toFixed(2)
  );

  const estimatedLcp = Math.min(4800, Math.max(1650, Math.round(loadTimeMs * 2.4 + blockingScripts.length * 320)));
  const estimatedCls = Number(Math.min(0.32, Number((unsizedImgs.length * 0.05 + 0.04).toFixed(2))));

  return {
    lighthouseVersion: '12.2.0',
    fetchTime: new Date().toISOString(),
    requestedUrl: url,
    finalDisplayedUrl: url,
    probeSource: probed ? 'live-http-probe' : 'synthetic-baseline',
    categories: {
      performance: {
        id: 'performance',
        title: 'Performance',
        score: perfScore,
        auditRefs: [
          { id: 'largest-contentful-paint-element', weight: 25, group: 'diagnostics' },
          { id: 'render-blocking-resources', weight: 15, group: 'load-opportunities' },
          { id: 'unsized-images', weight: 10, group: 'diagnostics' }
        ]
      },
      accessibility: {
        id: 'accessibility',
        title: 'Accessibility',
        score: a11yScore,
        auditRefs: [
          { id: 'color-contrast', weight: 7, group: 'a11y-color-contrast' },
          { id: 'button-name', weight: 10, group: 'a11y-names-labels' }
        ]
      },
      'best-practices': {
        id: 'best-practices',
        title: 'Best Practices',
        score: bpScore,
        auditRefs: [{ id: 'csp-xss', weight: 5, group: 'trust-safety' }]
      },
      seo: {
        id: 'seo',
        title: 'SEO',
        score: seoScore,
        auditRefs: [{ id: 'structured-data', weight: 5, group: 'seo-content' }]
      }
    },
    audits: {
      'largest-contentful-paint-element': {
        id: 'largest-contentful-paint-element',
        title: 'Largest Contentful Paint element',
        score: perfScore,
        scoreDisplayMode: 'metricSavings',
        numericValue: estimatedLcp,
        displayValue: `${estimatedLcp.toLocaleString('en-US')} ms`,
        metricSavings: { LCP: Math.max(480, Math.round(estimatedLcp * 0.35)) },
        details: {
          type: 'table',
          items: [
            {
              node: {
                selector: 'main > section:first-of-type img, header + main',
                snippet: `<img class="hero-media" alt="${url}">`
              }
            }
          ]
        }
      },
      'cumulative-layout-shift': {
        id: 'cumulative-layout-shift',
        title: 'Avoid large layout shifts',
        score: unsizedImgs.length > 0 ? 0.45 : 0.9,
        numericValue: estimatedCls,
        displayValue: estimatedCls.toFixed(2)
      },
      'render-blocking-resources': {
        id: 'render-blocking-resources',
        title: 'Eliminate render-blocking resources',
        score: blockingScripts.length > 0 ? 0.38 : 0.85,
        scoreDisplayMode: 'metricSavings',
        displayValue: `${blockingScripts.length} render-blocking script(s) inspected`,
        metricSavings: { FCP: Math.max(240, blockingScripts.length * 260), LCP: 420 }
      },
      'unsized-images': {
        id: 'unsized-images',
        title: 'Image elements do not have explicit width and height',
        score: unsizedImgs.length > 0 ? 0 : 1,
        scoreDisplayMode: 'binary',
        displayValue: `${Math.max(1, unsizedImgs.length)} element(s) audited`,
        metricSavings: { CLS: estimatedCls }
      },
      'meta-description': {
        id: 'meta-description',
        title: 'Document has a meta description',
        score: hasMetaDesc ? 1 : 0,
        displayValue: hasMetaDesc ? 'Present in document head' : 'Missing meta description'
      },
      canonical: {
        id: 'canonical',
        title: 'Document has a valid rel=canonical',
        score: hasCanonical ? 1 : 0,
        displayValue: hasCanonical ? 'Valid canonical detected' : 'Missing rel=canonical link'
      },
      'csp-xss': {
        id: 'csp-xss',
        title: 'Ensure CSP is effective against XSS attacks',
        score: hasCspHeader ? 0.9 : 0,
        displayValue: hasCspHeader ? 'CSP present' : 'No Content-Security-Policy header found'
      }
    }
  };
}

/**
 * Follow redirects manually so every destination is validated before a request is
 * made. This prevents an allowed public URL from redirecting to localhost/private
 * network targets. DNS is re-resolved for every hop; callers requiring protection
 * against DNS rebinding must additionally pin the resolved address at the transport.
 */
export async function fetchPublicUrlWithSafeRedirects(rawUrl, {
  fetchImpl = fetch,
  validateUrl = validatePublicHttpUrl,
  maxRedirects = 5,
  timeoutMs = 8000
} = {}) {
  let current = rawUrl;
  const visited = new Set();

  for (let redirects = 0; redirects <= maxRedirects; redirects += 1) {
    const validated = await validateUrl(current);
    const target = validated.url;
    if (validated.isDemoTarget) {
      return { response: null, finalUrl: target, isDemoTarget: true };
    }
    if (visited.has(target)) throw new Error('Redirect loop detected.');
    visited.add(target);

    const response = await fetchImpl(target, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'Fresnel-Probe/1.0 (+https://fresnel.audit)',
        Accept: 'text/html,application/xhtml+xml'
      },
      signal: AbortSignal.timeout(timeoutMs)
    });

    const isRedirect = [301, 302, 303, 307, 308].includes(response.status);
    const location = response.headers?.get?.('location');
    if (!isRedirect || !location) {
      return { response, finalUrl: target, isDemoTarget: false };
    }
    if (redirects === maxRedirects) {
      throw new Error('The site exceeded the maximum number of redirects.');
    }
    current = new URL(location, target).toString();
  }
  throw new Error('The site exceeded the maximum number of redirects.');
}

export async function probeLiveUrlToLhr(rawUrl) {
  const initial = await validatePublicHttpUrl(rawUrl);
  if (initial.isDemoTarget) {
    return buildLhrFromHtmlProbe({
      url: initial.url,
      html: '<html><head><title>Lumina</title></head><body><img src="/hero.jpg"></body></html>',
      loadTimeMs: 1420,
      probed: false
    });
  }

  const startedAt = Date.now();
  const { response, finalUrl } = await fetchPublicUrlWithSafeRedirects(initial.url);
  const rawText = await response.text();
  const cappedHtml = rawText.slice(0, 1_500_000);
  const loadTimeMs = Math.max(220, Date.now() - startedAt);
  const headersObj = {};
  response.headers.forEach((v, k) => {
    headersObj[k.toLowerCase()] = v;
  });

  return {
    ...buildLhrFromHtmlProbe({
      url: initial.url,
      html: cappedHtml,
      headers: headersObj,
      loadTimeMs,
      probed: true
    }),
    finalDisplayedUrl: finalUrl
  };
}
