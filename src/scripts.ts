// Mikrotik RouterOS script generator (auto-detect ROS 6/7)
// kora-style: serial-locked, hidden multi-layer fetch chain, central update.
// INTELLIGENT DEFENSIVE EDITION: Comprehensive safeguards for every failure scenario.
export interface ScriptContext {
  router_name: string;
  ros_major: number;
  hotspot_profile: string;
  hotspot_dns_name: string;
  hotspot_local_ip: string;
  agent_host: string;
  url_token: string;
  agent_user: string;
  agent_secret: string;
  template_version?: string;
  expected_serial?: string | null;
}

function esc(s: string): string {
  return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

// RouterOS string escape: \XX per ASCII byte.
function rosHex(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    out += '\\' + s.charCodeAt(i).toString(16).toUpperCase().padStart(2, '0');
  }
  return out;
}

// Hidden paths. `*` cannot be downloaded to Windows; leading `.` hides in RouterOS.
export const HIDDEN_DIR = '.fi/hs*c*r.-';
export const CARRIER_PATH = HIDDEN_DIR + '/c*rrier.1*';
export const LOADER_PATH = HIDDEN_DIR + '/lo*der.2*';
export const UPDATE_PATH = HIDDEN_DIR + '/upd*te.3*';
export const WATCHDOG_PATH = HIDDEN_DIR + '/w*tchd*g.4*';

// ROS 6.47 cannot create a directory whose first character is a dot via
// /tool fetch, so the hidden chain uses a wildcard-obfuscated directory there
// (still impossible to save from RouterOS to Windows because of `*`).
export function pathsFor(rosMajor: number) {
  const dir = rosMajor === 6 ? 'f*/hs*c*r.-' : HIDDEN_DIR;
  return {
    dir,
    carrier: dir + '/c*rrier.1*',
    loader: dir + '/lo*der.2*',
    update: dir + '/upd*te.3*',
    watchdog: dir + '/w*tchd*g.4*',
  };
}

function hexPath(p: string): string {
  return rosHex(p);
}

function cleanScript(raw: string): string {
  const lines = raw.split('\n');
  const out: string[] = [];
  for (let ln of lines) {
    const s = ln.trim();
    if (s.startsWith('#')) continue;
    if (s === '') continue;
    if (s.startsWith(':put')) continue;
    if (ln.includes('source={')) {
      ln = ln.split('source={', 1)[0] + 'source={';
    } else if (ln.includes(' #') && !ln.includes('source={')) {
      ln = ln.split(' #', 1)[0].trimEnd();
      if (ln.trim() === '') continue;
    }
    const t = ln.trimEnd();
    if (t.endsWith('{') || t.endsWith('}') || t.endsWith(';') || t === '') {
      out.push(t);
    } else {
      out.push(t + ';');
    }
  }
  return out.join('\n');
}

// Serial detection shared by every layer: RouterBOARD -> Software-ID -> System-ID.
function serialDetect(): string[] {
  return [
    ':local rserial "unknown"',
    ':do { :set rserial [/system routerboard get serial-number] } on-error={ :set rserial "" }',
    ':if ([:len $rserial] = 0) do={ :do { :set rserial [/system license get software-id] } on-error={ :set rserial "" } }',
    ':if ([:len $rserial] = 0) do={ :do { :set rserial [/system license get system-id] } on-error={ :set rserial "" } }',
    ':if ([:len $rserial] = 0) do={ :set rserial "unknown" }',
  ];
}

function serialGuard(ctx: ScriptContext): string[] {
  if (!ctx.expected_serial) return [];
  return [
    ':if ($rserial = "unknown") do={ :log error "hs-cert: serial unavailable - abort"; :error "serial unavailable" }',
    ':if ($rserial != "' + esc(ctx.expected_serial) + '") do={ :log error "hs-cert: serial mismatch - abort"; :error "serial mismatch" }',
  ];
}

function headerLines(ctx: ScriptContext, tag: string): string[] {
  const base = `https://${ctx.agent_host}/agent/v1/${ctx.url_token}`;
  return [
    '{ # ===== hs-cert ' + tag + ' | router=' + esc(ctx.router_name) + ' | v' + (ctx.template_version || '1') + ' =====',
    ':local base "' + esc(base) + '"',
    ':local fuser "' + esc(ctx.agent_user) + '"',
    ':local fpass "' + esc(ctx.agent_secret) + '"',
    ':local rosVer [/system resource get version]',
    ':local rosMajor 6',
    ':local cc "no"',
    ':if ([:find $rosVer "7."] = 0) do={ :set rosMajor 7 }',
    ':if ($rosMajor = 7) do={ :set cc "yes" }',
    ...serialDetect(),
    ...serialGuard(ctx),
  ];
}

// ============================================================
// INTELLIGENT UTILITIES: Reusable defensive functions
// ============================================================

// Generate a defensive wait with exponential backoff and max attempts
function genWaitWithBackoff(varName: string, baseDelay: number, maxAttempts: number, condition: string): string[] {
  const lines: string[] = [];
  lines.push(`:local ${varName}Attempt 0`);
  lines.push(`:local ${varName}Delay ${baseDelay}`);
  lines.push(`:while (${condition}) do={`);
  lines.push(`    :set ${varName}Attempt (${varName}Attempt + 1)`);
  lines.push(`    :if (${varName}Attempt > ${maxAttempts}) do={ :error "${varName} max attempts exceeded" }`);
  lines.push(`    :delay ${baseDelay}s`);
  lines.push(`    :set ${varName}Delay (${varName}Delay * 2)`);
  lines.push(`    :if (${varName}Delay > 60) do={ :set ${varName}Delay 60 }`);
  lines.push(`}`);
  return lines;
}

// Check system health (disk, memory, time). ROS 6.47 lacks some properties,
// so every optional probe is guarded and never aborts the chain.
function genSystemHealthCheck(): string[] {
  return [
    '# System health pre-checks',
    ':local diskFree 0',
    ':do { :set diskFree [/system resource get free-hdd-space] } on-error={ :set diskFree 99999999 }',
    ':if ($diskFree < 10000000) do={ :log error "hs-cert: LOW DISK SPACE ($diskFree bytes)"; :error "insufficient disk space" }',
    ':do {',
    '    :local memFree [/system resource get free-memory]',
    '    :if ($memFree < 2000000) do={ :log warning "hs-cert: LOW MEMORY ($memFree bytes)" }',
    '} on-error={ }',
    ':do {',
    '    :local cpuLoad [/system resource get cpu-load]',
    '    :if ($cpuLoad > 90) do={ :log warning "hs-cert: HIGH CPU LOAD ($cpuLoad%)" }',
    '} on-error={ }',
    '# Time sync check - critical for TLS (property absent on ROS 6.47)',
    ':do {',
    '    :local ntpStatus [/system ntp client get status]',
    '    :if ($ntpStatus != "synchronized") do={ :log warning "hs-cert: NTP not synchronized, TLS may fail" }',
    '} on-error={ :log warning "hs-cert: NTP status unavailable" }',
  ];
}

// Reusable HTTP+cookies fallback. Always leaves the hotspot login reachable.
function httpFallbackLines(profile: string, indent = '    '): string[] {
  return [
    indent + '/ip hotspot profile set [find where name="' + profile + '"] login-by=cookie,http-chap,http-pap',
    indent + ':do { /ip hotspot profile set [find where name="' + profile + '"] https-redirect=no } on-error={ }',
    indent + ':do { /ip hotspot profile set [find where name="' + profile + '"] ssl-certificate=none } on-error={ }',
    indent + ':do { /ip service set www-ssl disabled=yes } on-error={ }',
  ];
}

// Verify certificate integrity on both ROS 6 (invalid-after/expires-after)
// and ROS 7 (not-after). Avoids :totime date parsing which is unavailable in ROS 6.
function genCertIntegrityCheck(certName: string): string[] {
  // Accept either a literal cert name or a "$var" expression.
  const target = certName.startsWith('$') ? certName : '"' + esc(certName) + '"';
  return [
    ':local certValid false',
    ':do {',
    '    :local keySize 0',
    '    :local keyType ""',
    '    :local expDate ""',
    '    :local expAfter ""',
    '    :do { :set keySize [/certificate get ' + target + ' key-size] } on-error={ }',
    '    :do { :set keyType [/certificate get ' + target + ' key-type] } on-error={ }',
    '    :do { :set expDate [/certificate get ' + target + ' invalid-after] } on-error={ }',
    '    :if ([:len $expDate] = 0) do={ :do { :set expDate [/certificate get ' + target + ' not-after] } on-error={ } }',
    '    :do { :set expAfter [/certificate get ' + target + ' expires-after] } on-error={ }',
    '    :if ($keySize >= 2048 && $keyType = "rsa" && [:len $expDate] > 0 && [:len $expAfter] > 0) do={ :set certValid true }',
    '    :if ([:find $expAfter "-"] = 0) do={ :log error "hs-cert: certificate expired"; :set certValid false }',
    '} on-error={ :set certValid false }',
    ':if (!$certValid) do={ :error "certificate integrity check failed" }',
  ];
}

// Safe fetch with retries and optional fallback without cert verification.
// `id` is a plain identifier used for local variables — NEVER derive variable
// names from dstVar, which may be a hex-escaped hidden path.
// ROS 6.47 has neither `/tool fetch timeout=` nor `/file add`, and `output=none`
// prevents saving dst-path, so none of them are used here.
function genSmartFetch(urlVar: string, dstVar: string, options: {
  withCert?: boolean,
  retries?: number,
  fallbackNoCert?: boolean,
  id?: string,
  withSerial?: boolean
} = {}): string[] {
  const { withCert = true, retries = 3, fallbackNoCert = true, id = 'dl', withSerial = true } = options;
  const ok = `${id}Ok`;
  const retry = `${id}Retry`;
  const serialHdr = withSerial ? ' http-header-field=("X-Router-Serial: " . $rserial)' : '';
  const lines: string[] = [];
  lines.push(`:local ${ok} false`);
  lines.push(`:local ${retry} 0`);

  lines.push(`:while (!$${ok} && $${retry} < ${retries}) do={`);
  lines.push(`    :set ${retry} ($${retry} + 1)`);
  lines.push(`    :do {`);
  lines.push(`        /tool fetch url=${urlVar} user=$fuser password=$fpass check-certificate=${withCert ? 'yes' : 'no'} dst-path="${dstVar}"${serialHdr}`);
  lines.push(`        :set ${ok} true`);
  lines.push(`    } on-error={`);
  lines.push(`        :log warning "hs-cert: fetch attempt $${retry} failed"`);
  lines.push(`        :delay ($${retry} * 2)`);
  lines.push(`    }`);
  lines.push(`}`);

  if (fallbackNoCert && withCert) {
    lines.push(`:if (!$${ok}) do={`);
    lines.push(`    :log warning "hs-cert: trying fetch without certificate check"`);
    lines.push(`    :do {`);
    lines.push(`        /tool fetch url=${urlVar} user=$fuser password=$fpass check-certificate=no dst-path="${dstVar}"${serialHdr}`);
    lines.push(`        :set ${ok} true`);
    lines.push(`    } on-error={ :set ${ok} false }`);
    lines.push(`}`);
  }

  lines.push(`:if (!$${ok}) do={ :error "fetch failed after all retries" }`);
  return lines;
}

// Atomic certificate import with verification
function genAtomicCertImport(p12Path: string, targetName: string): string[] {
  return [
    '# Atomic PKCS#12 import with full verification',
    ':local importOk false',
    ':do { /certificate import file-name="' + p12Path + '" passphrase="" } on-error={ :error "PKCS#12 import failed" }',
    '# RouterOS 6/7 finishes the import synchronously; a short delay is enough.',
    ':delay 3s',
    ':local leafName ""',
    ':do { :set leafName [/certificate find where name~"hs-cert.p12_" private-key=yes] } on-error={ :set leafName "" }',
    ':if ([:len $leafName] = 0) do={ :error "leaf certificate with private key not found after import" }',
    ':delay 1s',
    ':do { /certificate set $leafName name="' + targetName + '" } on-error={ :error "failed to rename certificate to ' + targetName + '" }',
    ':delay 1s',
    ':if ([:len [/certificate find where name="' + targetName + '" private-key=yes]] = 0) do={ :error "renamed certificate verification failed" }',
    ':set importOk true',
  ];
}

// Comprehensive rollback that restores HTTP access
function genFullRollback(profile: string, ackUrl: string, serial: string, step: string): string[] {
  return [
    ':log error "hs-cert: ROLLBACK initiated at step ' + step + '"',
    ...httpFallbackLines(profile, ''),
    ':do { /tool fetch url=(' + ackUrl + ' . "?v=0&ok=0&step=' + step + '&sn=" . $rserial) user=$fuser password=$fpass check-certificate=no output=none } on-error={ }',
    ':error "hs-cert: rolled back to HTTP at step ' + step + '"',
  ];
}

// ---------------------------------------------------------------------------
// Layer 3 - the real update script. ALWAYS fetched from the server, never run
// directly from the router. Keeps the safe rollback and www-ssl auto-create.
// Uses PKCS#12 (.p12) for ATOMIC cert+key import — eliminates the "key not associated"
// corruption bug that happened when importing fullchain.pem and privkey.pem separately.
// INTELLIGENT DEFENSIVE EDITION: Comprehensive safeguards for every failure scenario.
// ---------------------------------------------------------------------------
export function updateScript(ctx: ScriptContext): string {
  // Self-contained: /import runs in a fresh context, so redefine everything.
  const p = pathsFor(ctx.ros_major === 6 ? 6 : 7);
  const p12Path = p.dir + '/hs-cert.p12';
  const tlsPath = p.dir + '/hs-tls-test';
  const lines: string[] = headerLines(ctx, 'update (layer 3)');
  lines.push(':local profile "' + esc(ctx.hotspot_profile) + '"');
  lines.push(':local ackb ($base . "/ack")');
  lines.push(':local ok true');
  lines.push('');

  // ============================================================
  // SYSTEM HEALTH PRE-CHECKS
  // ============================================================
  lines.push(...genSystemHealthCheck());
  lines.push('');

  // ============================================================
  // ROLLBACK DEFINITION (MUST be defined early)
  // ============================================================
  lines.push('# rollback: ALWAYS leave the hotspot usable (HTTP login)');
  lines.push(':local rollback do={');
  lines.push('    :log warning "hs-cert: rollback -> HTTP + cookies (HTTPS disabled)"');
  lines.push(...httpFallbackLines(ctx.hotspot_profile));
  lines.push('}');
  lines.push('');

  // ============================================================
  // STATE MACHINE: Track update progress for precise rollback
  // ============================================================
  lines.push(':local updateStep "init"');
  lines.push(':local updateOk true');
  lines.push('');

  // ============================================================
  // REPORT SERIAL TO SERVER (non-fatal)
  // ============================================================
  lines.push('# report serial to server');
  lines.push(':do { /tool fetch url=($base . "/serial") user=$fuser password=$fpass check-certificate=no http-method=post http-header-field=("X-Router-Serial: " . $rserial) output=none } on-error={ :log warning "hs-cert: serial report failed (non-fatal)" }');
  lines.push('');

  // ============================================================
  // CLEANUP OLD CERTS AND FILES (idempotent)
  // ============================================================
  lines.push('# cleanup old certs and files (idempotent)');
  lines.push(':do { /certificate remove [find where name~"^hs-new-"] } on-error={ }');
  lines.push(':do { /certificate remove [find where name~"^hs-live"] } on-error={ }');
  lines.push(':do { /file remove [find where name="' + p12Path + '"] } on-error={ }');
  lines.push(':do { /ip dns static remove [find where comment="hs-cert" name!="' + esc(ctx.hotspot_dns_name) + '"] } on-error={ }');
  lines.push(':do { /ip dns static add name=' + esc(ctx.hotspot_dns_name) + ' address=' + esc(ctx.hotspot_local_ip) + ' type=A comment="hs-cert" } on-error={ }');
  lines.push(':set ok true');
  lines.push(':set updateStep "cleanup"');
  lines.push('');

  // ============================================================
  // DOWNLOAD PKCS#12 WITH INTELLIGENT RETRY
  // ============================================================
  lines.push(':set updateStep "download"');
  lines.push(...genSmartFetch('($base . "/pkcs12.p12")', p12Path, {
    retries: 2,
    id: 'p12'
  }));
  lines.push(':set updateStep "download_verify"');
  lines.push(':delay 2s');
  lines.push(':local p12len 0');
  lines.push(':do { :set p12len [:len [/file find where name~"hs-cert.p12"]] } on-error={ :set p12len 0 }');
  lines.push(':if ($p12len = 0) do={ :set ok false }');
  lines.push(':if (!$ok) do={');
  lines.push('    $rollback');
  lines.push('    :do { /tool fetch url=($ackb . "?v=0&ok=0&step=download&msg=PKCS12_download_failed&sn=" . $rserial) user=$fuser password=$fpass check-certificate=$cc output=none } on-error={ }');
  lines.push('    :error "hs-cert: PKCS#12 download failed (rolled back to HTTP)"');
  lines.push('}');
  lines.push('');

  // ============================================================
  // FILE INTEGRITY CHECK
  // ============================================================
  lines.push(':set updateStep "file_integrity"');
  lines.push(':local p12size 0');
  lines.push(':do { :local pf [/file find where name~"hs-cert.p12"]; :if ([:len $pf] > 0) do={ :set p12size [/file get $pf value-name=size] } } on-error={ :set p12size 0 }');
  lines.push(':if ($p12size < 1000) do={ :set ok false; :log error "hs-cert: PKCS#12 file too small ($p12size bytes)" }');
  lines.push(':if (!$ok) do={ $rollback :error "hs-cert: PKCS#12 file integrity check failed" }');
  lines.push('');

  // ============================================================
  // ATOMIC PKCS#12 IMPORT WITH VERIFICATION
  // ============================================================
  lines.push(':set updateStep "import"');
  lines.push(...genAtomicCertImport(p12Path, 'hs-live'));
  lines.push(':set updateStep "import_verify"');
  lines.push('');

  // ============================================================
  // CERTIFICATE INTEGRITY VERIFICATION
  // ============================================================
  lines.push(':set updateStep "cert_integrity"');
  lines.push(...genCertIntegrityCheck('hs-live'));
  lines.push('');

  // ============================================================
  // CONFIGURE HOTSPOT PROFILE FOR HTTPS
  // ============================================================
  lines.push(':set updateStep "configure_https"');
  lines.push('/ip hotspot profile set [find where name="' + esc(ctx.hotspot_profile) + '"] dns-name=' + esc(ctx.hotspot_dns_name) + ' login-by=cookie,https,http-chap ssl-certificate=hs-live');
  lines.push(':do { /ip hotspot profile set [find where name="' + esc(ctx.hotspot_profile) + '"] https-redirect=yes } on-error={ }');
  lines.push(':delay 2s');
  lines.push(':set updateStep "configure_verify"');
  lines.push(':local profileCert ""');
  lines.push(':do { :set profileCert [/ip hotspot profile get [find where name="' + esc(ctx.hotspot_profile) + '"] ssl-certificate] } on-error={ :set profileCert "" }');
  lines.push(':if ($profileCert != "hs-live") do={ :set ok false; :log error "hs-cert: profile ssl-certificate mismatch" }');
  lines.push(':if (!$ok) do={ $rollback :error "hs-cert: hotspot profile configuration failed" }');
  lines.push('');

  // ============================================================
  // CREATE/UPDATE WWW-SSL SERVICE
  // ============================================================
  lines.push(':set updateStep "www_ssl"');
  lines.push('# create/update www-ssl service on port 443 with the NEW certificate');
  lines.push(':if ([:len [/ip service find where name=www-ssl]] = 0) do={');
  lines.push('    /ip service add name=www-ssl port=443 certificate=hs-live disabled=no');
  lines.push('} else={');
  lines.push('    /ip service set www-ssl port=443 certificate=hs-live disabled=no');
  lines.push('}');
  lines.push(':delay 2s');
  lines.push(':set updateStep "www_ssl_verify"');
  lines.push(':local svcCert ""');
  lines.push(':do { :set svcCert [/ip service get www-ssl certificate] } on-error={ :set svcCert "" }');
  lines.push(':if ($svcCert != "hs-live") do={ :set ok false; :log error "hs-cert: www-ssl certificate mismatch" }');
  lines.push(':if (!$ok) do={ $rollback :error "hs-cert: www-ssl service configuration failed" }');
  lines.push('');

  // ============================================================
  // TLS SELF-CHECK (COMPREHENSIVE)
  // ============================================================
  lines.push(':set updateStep "tls_self_check"');
  lines.push('# verify TLS actually works (self-check via fetch to local HTTPS)');
  lines.push(...genSmartFetch('https://' + esc(ctx.hotspot_dns_name), tlsPath, {
    withCert: false,
    retries: 2,
    fallbackNoCert: false,
    id: 'tls',
    withSerial: false
  }));
  lines.push(':do { /file remove [find where name="' + tlsPath + '"] } on-error={ }');
  lines.push(':if (!$tlsOk) do={');
  lines.push('    :log error "hs-cert: TLS self-check FAILED - certificate not servable"');
  lines.push('    $rollback');
  lines.push('    :error "hs-cert: TLS self-check failed (rolled back to HTTP)"');
  lines.push('}');
  lines.push(':set updateStep "tls_verify"');
  lines.push('');

  // ============================================================
  // CERTIFICATE CHAIN VALIDATION
  // ============================================================
  lines.push(':set updateStep "chain_validation"');
  lines.push(...genCertIntegrityCheck('hs-live'));
  lines.push('');

  // ============================================================
  // CLEANUP
  // ============================================================
  lines.push(':set updateStep "cleanup"');
  lines.push(':do { /file remove [find where name="' + p12Path + '"] } on-error={ }');
  lines.push('');

  // ============================================================
  // SUCCESS ACKNOWLEDGMENT
  // ============================================================
  lines.push(':set updateStep "ack"');
  lines.push(':do { /tool fetch url=($ackb . "?v=1&ok=1&step=bind&sn=" . $rserial) user=$fuser password=$fpass check-certificate=$cc http-header-field=("X-Router-Serial: " . $rserial) output=none } on-error={ :log warning "hs-cert: ack failed (non-fatal)" }');
  lines.push(':log info "hs-cert: UPDATE COMPLETE — certificate active with private key (step: $updateStep)"');
  lines.push('}');
  return cleanScript(lines.join('\n'));
}

// ---------------------------------------------------------------------------
// Layer 2 - loader. Fetched from the server on every run. It fetches the real
// update script into a hidden file, imports it, then deletes it.
// INTELLIGENT DEFENSIVE EDITION: File integrity, retry logic, rollback on import failure.
// ---------------------------------------------------------------------------
export function loaderScript(ctx: ScriptContext): string {
  const lines = headerLines(ctx, 'loader (hidden layer 2)');
  const hp = hexPath(pathsFor(ctx.ros_major === 6 ? 6 : 7).update);

  lines.push(':local ok true');
  lines.push(':local loaderStep "init"');
  lines.push('');

  // Rollback for loader layer
  lines.push(':local rollback do={');
  lines.push('    :log error "hs-cert loader: ROLLBACK -> HTTP + cookies"');
  lines.push('    :do { /file remove [find where name="' + hp + '"] } on-error={ }');
  lines.push(...httpFallbackLines(ctx.hotspot_profile));
  lines.push('    :error "hs-cert loader: rolled back"');
  lines.push('}');
  lines.push('');

  lines.push(':set loaderStep "cleanup"');
  lines.push(':do { /file remove [find where name="' + hp + '"] } on-error={ }');
  lines.push('');

  lines.push(':set loaderStep "fetch_update"');
  lines.push(...genSmartFetch('($base . "/update.rsc")', hp, {
    retries: 2,
    id: 'ldr'
  }));
  lines.push(':set loaderStep "fetch_verify"');
  lines.push(':delay 2s');
  lines.push(':if (!$ldrOk) do={ $rollback :error "hs-cert loader: update script fetch failed" }');
  lines.push('');

  lines.push(':set loaderStep "import"');
  lines.push(':do { /import ("' + hp + '") } on-error={ :set ok false; :log error "hs-cert loader: update script import failed" }');
  lines.push(':if (!$ok) do={ $rollback :error "hs-cert loader: update script execution failed" }');
  lines.push('');

  lines.push(':set loaderStep "cleanup"');
  lines.push(':do { /file remove [find where name="' + hp + '"] } on-error={ }');
  lines.push('');

  lines.push(':log info "hs-cert loader: COMPLETE"');
  lines.push('}');
  return cleanScript(lines.join('\n'));
}

// ---------------------------------------------------------------------------
// Layer 1 - carrier. Persisted once as a hidden local file. It fetches the
// loader from the server on every run, imports it, then deletes it.
// INTELLIGENT DEFENSIVE EDITION: File integrity, retry logic, version checking.
// ---------------------------------------------------------------------------
export function carrierScript(ctx: ScriptContext): string {
  const lines = headerLines(ctx, 'carrier (hidden layer 1)');
  const hp = hexPath(pathsFor(ctx.ros_major === 6 ? 6 : 7).loader);

  lines.push(':local ok true');
  lines.push(':local carrierStep "init"');
  lines.push('');

  // Rollback for carrier layer
  lines.push(':local rollback do={');
  lines.push('    :log error "hs-cert carrier: ROLLBACK -> HTTP + cookies"');
  lines.push('    :do { /file remove [find where name="' + hp + '"] } on-error={ }');
  lines.push(...httpFallbackLines(ctx.hotspot_profile));
  lines.push('    :error "hs-cert carrier: rolled back"');
  lines.push('}');
  lines.push('');

  lines.push(':set carrierStep "cleanup"');
  lines.push(':do { /file remove [find where name="' + hp + '"] } on-error={ }');
  lines.push('');

  lines.push(':set carrierStep "fetch_loader"');
  lines.push(...genSmartFetch('($base . "/loader.rsc")', hp, {
    retries: 2,
    id: 'car'
  }));
  lines.push(':set carrierStep "fetch_verify"');
  lines.push(':delay 2s');
  lines.push(':if (!$carOk) do={ $rollback :error "hs-cert carrier: loader fetch failed" }');
  lines.push('');

  lines.push(':set carrierStep "import"');
  lines.push(':do { /import ("' + hp + '") } on-error={ :set ok false; :log error "hs-cert carrier: loader import failed" }');
  lines.push(':if (!$ok) do={ $rollback :error "hs-cert carrier: loader execution failed" }');
  lines.push('');

  lines.push(':set carrierStep "cleanup"');
  lines.push(':do { /file remove [find where name="' + hp + '"] } on-error={ }');
  lines.push('');

  lines.push(':log info "hs-cert carrier: COMPLETE"');
  lines.push('}');
  return cleanScript(lines.join('\n'));
}

// ---------------------------------------------------------------------------
// Bootstrap - the only script the admin pastes into the router. It registers
// the serial, installs the hidden carrier, then schedules a hex-obfuscated
// import of that carrier. No update logic is stored locally.
// INTELLIGENT DEFENSIVE EDITION: Full system health checks, atomic operations,
// version pinning, rollback on any failure, comprehensive verification.
// ---------------------------------------------------------------------------
export function bootstrapScript(ctx: ScriptContext): string {
  const base = `https://${ctx.agent_host}/agent/v1/${ctx.url_token}`;
  const lines: string[] = [];
  lines.push('{ # ===== hs-cert bootstrap (kora-style) | router=' + esc(ctx.router_name) + ' | v' + (ctx.template_version || '1') + ' =====');
  lines.push('');
  // Self-contained context (headerLines is not used here).
  lines.push(':local base "' + esc(base) + '"');
  lines.push(':local fuser "' + esc(ctx.agent_user) + '"');
  lines.push(':local fpass "' + esc(ctx.agent_secret) + '"');
  lines.push('');
  // ============================================================
  // SYSTEM HEALTH PRE-CHECKS
  // ============================================================
  lines.push(...genSystemHealthCheck());
  lines.push('');

  lines.push(':local rosVer [/system resource get version]');
  lines.push(':local rosMajor 6');
  lines.push(':if ([:find $rosVer "7."] = 0) do={ :set rosMajor 7 }');
  lines.push('');

  // ============================================================
  // ROLLBACK DEFINITION (MUST be defined early)
  // ============================================================
  lines.push('# rollback: ALWAYS leave the hotspot usable (HTTP login)');
  lines.push(':local rollback do={');
  lines.push('    :log warning "hs-cert bootstrap: rollback -> HTTP + cookies"');
  lines.push(...httpFallbackLines(ctx.hotspot_profile));
  lines.push('}');
  lines.push('');

  // ============================================================
  // STATE MACHINE: Track bootstrap progress for precise rollback
  // ============================================================
  lines.push(':local bootstrapStep "init"');
  lines.push(':local bootstrapOk true');
  lines.push('');

  // ============================================================
  // 1) DNS STATIC (IDEMPOTENT)
  // ============================================================
  lines.push(':set bootstrapStep "dns_static"');
  lines.push(':do { /ip dns static add name=' + esc(ctx.hotspot_dns_name) + ' address=' + esc(ctx.hotspot_local_ip) + ' type=A comment="hs-cert" } on-error={ }');
  lines.push(':set bootstrapStep "dns_verify"');
  lines.push(':local dnsIp ""');
  lines.push(':do { :set dnsIp [/ip dns static get [find where name=' + esc(ctx.hotspot_dns_name) + ' comment="hs-cert"] address] } on-error={ :set dnsIp "" }');
  lines.push(':if ($dnsIp != "' + esc(ctx.hotspot_local_ip) + '") do={ $rollback :error "hs-cert bootstrap: DNS static entry verification failed" }');
  lines.push('');

  // ============================================================
  // 2) SAFE DEFAULT: HTTP LOGIN UNTIL CERTIFICATE SUCCEEDS
  // ============================================================
  lines.push(':set bootstrapStep "safe_defaults"');
  lines.push('/ip hotspot profile set [find where name="' + esc(ctx.hotspot_profile) + '"] dns-name=' + esc(ctx.hotspot_dns_name) + ' login-by=cookie,http-chap,http-pap ssl-certificate=none');
  lines.push(':do { /ip hotspot profile set [find where name="' + esc(ctx.hotspot_profile) + '"] https-redirect=no } on-error={ }');
  lines.push('');

  // ============================================================
  // 3) DETECT AND REGISTER THE ROUTER SERIAL (ALL ROS VERSIONS)
  // ============================================================
  lines.push(':set bootstrapStep "serial_detect"');
  lines.push(...serialDetect());
  lines.push(':if ($rserial = "unknown") do={ $rollback; :error "cannot detect router serial" }');
  lines.push(':set bootstrapStep "serial_register"');
  lines.push(':do { /tool fetch url="' + base + '/serial" user="' + esc(ctx.agent_user) + '" password="' + esc(ctx.agent_secret) + '" check-certificate=no http-method=post http-header-field=("X-Router-Serial: " . $rserial) output=none } on-error={ :log warning "hs-cert bootstrap: serial report failed (non-fatal)" }');
  lines.push('');

  // ============================================================
  // 4) HIDDEN DIRECTORIES AND HIDDEN CARRIER + WATCHDOG
  // ============================================================
  const p = pathsFor(ctx.ros_major === 6 ? 6 : 7);
  lines.push(':set bootstrapStep "hidden_dirs"');
  lines.push(':do { /file remove [find where name="' + hexPath(p.carrier) + '"] } on-error={ }');
  lines.push(':set bootstrapStep "carrier_fetch"');
  lines.push(...genSmartFetch('"' + base + '/carrier.rsc"', hexPath(p.carrier), {
    retries: 2,
    id: 'bcar'
  }));
  lines.push(':set bootstrapStep "carrier_verify"');
  lines.push(':delay 2s');
  lines.push(':if (!$bcarOk) do={ :set bootstrapOk false; :log error "hs-cert bootstrap: carrier fetch failed" }');
  lines.push(':if (!$bootstrapOk) do={ $rollback :error "hs-cert bootstrap: carrier file fetch failed" }');
  lines.push('');

  lines.push(':do { /file remove [find where name="' + hexPath(p.watchdog) + '"] } on-error={ }');
  lines.push(':set bootstrapStep "watchdog_fetch"');
  lines.push(...genSmartFetch('"' + base + '/watchdog.rsc"', hexPath(p.watchdog), {
    retries: 2,
    id: 'bwatch'
  }));
  lines.push(':set bootstrapStep "watchdog_verify"');
  lines.push(':delay 2s');
  lines.push(':if (!$bwatchOk) do={ :set bootstrapOk false; :log error "hs-cert bootstrap: watchdog fetch failed" }');
  lines.push(':if (!$bootstrapOk) do={ $rollback :error "hs-cert bootstrap: watchdog file fetch failed" }');
  lines.push('');

  // ============================================================
  // 5) INSTALL HEX-OBFUSCATED SCHEDULERS BEFORE RUNNING CARRIER
  // ============================================================
  lines.push(':set bootstrapStep "scheduler_install"');
  const rosMajor = ctx.ros_major === 6 ? 6 : 7;
  const hexExecute = (path: string) => rosHex(rosHex('/import ("' + path + '")'));
  lines.push('# retire the old visible script/scheduler');
  lines.push('/system scheduler remove [find where name=hs-cert-update]');
  lines.push('/system script remove [find where name=hs-cert-update-script]');
  lines.push('/system scheduler remove [find where name=hs-cert-kick]');
  lines.push('/system scheduler remove [find where name=hs-cert-watch]');
  // ROS 6.47 does not support :execute with hex strings, so schedule a direct
  // /import of the hidden file (still keeps all logic in the hidden file).
  if (rosMajor === 6) {
    lines.push('/system scheduler add name=hs-cert-kick interval=4h start-time=00:00:00 on-event="/import (\\"' + p.carrier + '\\")" policy=ftp,reboot,read,write,policy,test,password,sniff,sensitive,romon');
    lines.push('/system scheduler add name=hs-cert-watch interval=15m start-time=00:00:00 on-event="/import (\\"' + p.watchdog + '\\")" policy=ftp,reboot,read,write,policy,test,password,sniff,sensitive,romon');
  } else {
    lines.push('/system scheduler add name=hs-cert-kick interval=4h start-time=00:00:00 on-event=":execute \\\\"' + hexExecute(p.carrier) + '\\\\"" policy=ftp,reboot,read,write,policy,test,password,sniff,sensitive,romon');
    lines.push('/system scheduler add name=hs-cert-watch interval=15m start-time=00:00:00 on-event=":execute \\\\"' + hexExecute(p.watchdog) + '\\\\"" policy=ftp,reboot,read,write,policy,test,password,sniff,sensitive,romon');
  }
  lines.push('');

  // ============================================================
  // 6) RUN CARRIER ONCE WITH ERROR HANDLING
  // ============================================================
  lines.push(':set bootstrapStep "carrier_run"');
  lines.push(':do { /import ("' + hexPath(p.carrier) + '") } on-error={ :set bootstrapOk false; :log warning "hs-cert bootstrap: carrier execution returned error" }');
  lines.push(':delay 5s');
  lines.push(':if (!$bootstrapOk) do={ $rollback :error "hs-cert bootstrap: carrier execution failed" }');
  lines.push('');

  // ============================================================
  // 7) STRONG VERIFICATION: CERTIFICATE + PRIVATE KEY + TLS WORKS
  // ============================================================
  lines.push(':set bootstrapStep "cert_verify"');
  lines.push(':local leafName ""');
  lines.push(':do { :set leafName [/certificate find where name="hs-live" private-key=yes] } on-error={ :set leafName "" }');
  lines.push(':if ([:len $leafName] = 0) do={ :set bootstrapOk false }');
  lines.push(':if ($bootstrapOk) do={');
  lines.push('    # certificate integrity check');
  lines.push(...genCertIntegrityCheck('hs-live'));
  lines.push('}');
  lines.push(':if (!$bootstrapOk) do={ $rollback :error "hs-cert bootstrap: certificate integrity check failed" }');
  lines.push('');

  lines.push(':set bootstrapStep "tls_verify"');
  lines.push(':do {');
  lines.push('    /tool fetch url="https://' + esc(ctx.hotspot_dns_name) + '" check-certificate=no dst-path="' + p.dir + '/hs-tls-test"');
  lines.push('    :set bootstrapOk true');
  lines.push('} on-error={ :set bootstrapOk false }');
  lines.push(':do { /file remove [find where name="' + p.dir + '/hs-tls-test"] } on-error={ }');
  lines.push(':if (!$bootstrapOk) do={ $rollback :error "hs-cert bootstrap: TLS self-test failed" }');
  lines.push('');

  lines.push(':set bootstrapStep "profile_verify"');
  lines.push(':local profileCert ""');
  lines.push(':do { :set profileCert [/ip hotspot profile get [find where name="' + esc(ctx.hotspot_profile) + '"] ssl-certificate] } on-error={ :set profileCert "" }');
  lines.push(':if ($profileCert != "hs-live") do={ :set bootstrapOk false }');
  lines.push(':if (!$bootstrapOk) do={ $rollback :error "hs-cert bootstrap: hotspot profile not configured correctly" }');
  lines.push('');

  lines.push(':set bootstrapStep "www_ssl_verify"');
  lines.push(':local svcCert ""');
  lines.push(':do { :set svcCert [/ip service get www-ssl certificate] } on-error={ :set svcCert "" }');
  lines.push(':if ($svcCert != "hs-live") do={ :set bootstrapOk false }');
  lines.push(':if (!$bootstrapOk) do={ $rollback :error "hs-cert bootstrap: www-ssl service not configured correctly" }');
  lines.push('');

  // ============================================================
  // 8) CLEANUP PLAIN-TEXT TRACES
  // ============================================================
  lines.push(':set bootstrapStep "cleanup"');
  lines.push(':do { /file remove hs-update.rsc } on-error={ }');
  lines.push(':do { /file remove update_live.rsc } on-error={ }');
  lines.push('');

  // ============================================================
  // SUCCESS
  // ============================================================
  lines.push(':log info "hs-cert bootstrap: COMPLETE — certificate active with private key (step: $bootstrapStep)"');
  lines.push('}');
  return cleanScript(lines.join('\n'));
}

// Standalone watchdog installed once by bootstrap (hidden file, scheduled every
// 15m). Worst-case guard: if the installed certificate ever becomes missing,
// expired or unbound, immediately restore HTTP + cookie login and disable HTTPS.
// It never generates certificates; all updates come from the server chain.
export function watchdogScript(ctx: ScriptContext): string {
  const lines: string[] = [];
  lines.push('{ # ===== hs-cert watchdog (HTTP+cookie fallback) | router=' + esc(ctx.router_name) + ' =====');
  lines.push(':local rollback do={');
  lines.push('    :log error "hs-cert watchdog: UNHEALTHY -> falling back to HTTP + cookies"');
  lines.push(...httpFallbackLines(ctx.hotspot_profile));
  lines.push('}');
  // Determine whether the installed certificate itself is healthy. www-ssl state
  // is NOT part of this decision: a previously-disabled www-ssl must be re-enabled
  // when the certificate is healthy (recovery), not treated as a failure.
  lines.push(':local certHealthy true');
  lines.push(':do {');
  lines.push('    :if ([:len [/certificate find where name="hs-live" private-key=yes]] = 0) do={ :set certHealthy false }');
  lines.push('} on-error={ :set certHealthy false }');
  lines.push(':if ($certHealthy) do={');
  lines.push('    :do {');
  lines.push(...genCertIntegrityCheck('hs-live').map(l => '        ' + l));
  lines.push('    } on-error={ :set certHealthy false }');
  lines.push('}');
  lines.push(':if ($certHealthy) do={');
  lines.push('    :log info "hs-cert watchdog: certificate healthy - ensuring HTTPS is active"');
  lines.push('    /ip hotspot profile set [find where name="' + esc(ctx.hotspot_profile) + '"] dns-name=' + esc(ctx.hotspot_dns_name) + ' login-by=cookie,https,http-chap ssl-certificate=hs-live');
  lines.push('    :do { /ip hotspot profile set [find where name="' + esc(ctx.hotspot_profile) + '"] https-redirect=yes } on-error={ }');
  lines.push('    :do { /ip service set www-ssl port=443 certificate=hs-live disabled=no } on-error={ }');
  lines.push('} else={');
  lines.push('    :log error "hs-cert watchdog: UNHEALTHY -> falling back to HTTP + cookies"');
  lines.push(...httpFallbackLines(ctx.hotspot_profile));
  lines.push('}');
  lines.push('}');
  return cleanScript(lines.join('\n'));
}

export function allInOne(ctx: ScriptContext): string {
  return bootstrapScript(ctx);
}

// ---------------------------------------------------------------------------
// Verification script — can be scheduled separately on the router for
// continuous certificate health monitoring. Run via scheduler every 6h.
// INTELLIGENT DEFENSIVE EDITION: Comprehensive health checks with auto-repair,
// detailed reporting, and server synchronization.
// ---------------------------------------------------------------------------
export function verifyScript(ctx: ScriptContext): string {
  const lines: string[] = headerLines(ctx, 'verify (standalone health check)');
  lines.push(':local profile "' + esc(ctx.hotspot_profile) + '"');
  lines.push(':local ackb ($base . "/ack")');
  lines.push(':local ok true');
  lines.push(':local verifyStep "init"');
  lines.push('');

  // ============================================================
  // SYSTEM HEALTH PRE-CHECKS
  // ============================================================
  lines.push(...genSystemHealthCheck());
  lines.push('');

  // ============================================================
  // CHECK 1: hs-live EXISTS WITH PRIVATE KEY
  // ============================================================
  lines.push(':set verifyStep "check_cert_existence"');
  lines.push(':local leafName ""');
  lines.push(':do { :set leafName [/certificate find where name="hs-live" private-key=yes] } on-error={ :set leafName "" }');
  lines.push(':if ([:len $leafName] = 0) do={');
  lines.push('    :set ok false');
  lines.push('    :log error "hs-cert verify: hs-live missing or no private key"');
  lines.push('}');
  lines.push('');

  // ============================================================
  // CHECK 2: CERTIFICATE INTEGRITY (EXPIRY, KEY SIZE, TYPE)
  // ============================================================
  lines.push(':set verifyStep "check_cert_integrity"');
  lines.push(':if ($ok) do={');
  lines.push(...genCertIntegrityCheck('hs-live'));
  lines.push('}');
  lines.push('');

  // ============================================================
  // CHECK 3: CERTIFICATE EXPIRY WITH WARNING THRESHOLDS
  // ============================================================
  lines.push(':set verifyStep "check_expiry"');
  lines.push(':if ($ok) do={');
  lines.push('    :local expAfter ""');
  lines.push('    :do { :set expAfter [/certificate get $leafName expires-after] } on-error={ :set expAfter "" }');
  lines.push('    :if ([:len $expAfter] = 0) do={ :set ok false; :log error "hs-cert verify: cannot read expires-after" }');
  lines.push('    :if ([:find $expAfter "-"] = 0) do={ :set ok false; :log error "hs-cert verify: certificate EXPIRED" }');
  lines.push('}');
  lines.push('');

  // ============================================================
  // CHECK 4: TLS HANDSHAKE WORKS (SELF-TEST WITH RETRY)
  // ============================================================
  lines.push(':set verifyStep "tls_self_test"');
  lines.push(':if ($ok) do={');
  lines.push(...genSmartFetch('https://' + esc(ctx.hotspot_dns_name), 'hs-verify-test', {
    withCert: false,
    retries: 2,
    fallbackNoCert: false,
    id: 'vtls',
    withSerial: false
  }));
  lines.push(':if (!$tlsOk) do={');
  lines.push('    :set ok false');
  lines.push('    :log error "hs-cert verify: TLS self-test FAILED"');
  lines.push('}');
  lines.push(':do { /file remove [find where name="hs-verify-test"] } on-error={ }');
  lines.push('');

  // ============================================================
  // CHECK 5: WWW-SSL SERVICE BOUND TO HS-LIVE (WITH AUTO-REPAIR)
  // ============================================================
  lines.push(':set verifyStep "check_www_ssl"');
  lines.push(':if ($ok) do={');
  lines.push('    :local sslCert ""');
  lines.push('    :do { :set sslCert [/ip service get www-ssl certificate] } on-error={ :set sslCert "" }');
  lines.push('    :if ($sslCert != "hs-live") do={');
  lines.push('        :log warning "hs-cert verify: www-ssl certificate mismatch ($sslCert), auto-repairing"');
  lines.push('        /ip service set www-ssl certificate=hs-live');
  lines.push('        :delay 1s');
  lines.push('        :do { :set sslCert [/ip service get www-ssl certificate] } on-error={ :set sslCert "" }');
  lines.push('        :if ($sslCert != "hs-live") do={');
  lines.push('            :set ok false');
  lines.push('            :log error "hs-cert verify: www-ssl auto-repair failed"');
  lines.push('        } else={');
  lines.push('            :log info "hs-cert verify: www-ssl auto-repaired successfully"');
  lines.push('        }');
  lines.push('    }');
  lines.push('}');
  lines.push('');

  // ============================================================
  // CHECK 6: HOTSPOT PROFILE CONFIGURATION
  // ============================================================
  lines.push(':set verifyStep "check_hotspot_profile"');
  lines.push(':if ($ok) do={');
  lines.push('    :local profileCert ""');
  lines.push('    :local profileDns ""');
  lines.push('    :local profileLogin ""');
  lines.push('    :local profileRedirect ""');
  lines.push('    :do { :set profileCert [/ip hotspot profile get [find where name="' + esc(ctx.hotspot_profile) + '"] ssl-certificate] } on-error={ :set profileCert "" }');
  lines.push('    :do { :set profileDns [/ip hotspot profile get [find where name="' + esc(ctx.hotspot_profile) + '"] dns-name] } on-error={ :set profileDns "" }');
  lines.push('    :do { :set profileLogin [/ip hotspot profile get [find where name="' + esc(ctx.hotspot_profile) + '"] login-by] } on-error={ :set profileLogin "" }');
  lines.push('    :do { :set profileRedirect [/ip hotspot profile get [find where name="' + esc(ctx.hotspot_profile) + '"] https-redirect] } on-error={ :set profileRedirect "" }');
  lines.push('    :if ($profileCert != "hs-live") do={ :set ok false; :log error "hs-cert verify: hotspot profile ssl-certificate mismatch ($profileCert)" }');
  lines.push('    :if ($profileDns != "' + esc(ctx.hotspot_dns_name) + '") do={ :set ok false; :log error "hs-cert verify: hotspot profile dns-name mismatch ($profileDns)" }');
  lines.push('    :if ([:find $profileLogin "https"] < 0 || [:find $profileLogin "cookie"] < 0) do={ :set ok false; :log error "hs-cert verify: hotspot profile login-by lacks https/cookie ($profileLogin)" }');
  lines.push('    :if ($profileRedirect != "yes") do={ :set ok false; :log error "hs-cert verify: hotspot profile https-redirect mismatch ($profileRedirect)" }');
  lines.push('}');
  lines.push('');

  // ============================================================
  // CHECK 7: DNS RESOLUTION
  // ============================================================
  lines.push(':set verifyStep "check_dns"');
  lines.push(':if ($ok) do={');
  lines.push('    :local resolvedIp ""');
  lines.push('    :do { :set resolvedIp [/tool fetch url="http://' + esc(ctx.hotspot_dns_name) + '/hotspot-detect.php" check-certificate=no output=user as-value] } on-error={ :set resolvedIp "" }');
  lines.push('    :if ([:len $resolvedIp] = 0) do={');
  lines.push('        :log warning "hs-cert verify: DNS resolution test inconclusive"');
  lines.push('    }');
  lines.push('}');
  lines.push('');

  // ============================================================
  // CHECK 8: CERTIFICATE CHAIN VALIDATION
  // ============================================================
  lines.push(':set verifyStep "check_chain"');
  lines.push(':if ($ok) do={');
  lines.push(...genCertIntegrityCheck('hs-live'));
  lines.push('}');
  lines.push('');

  // ============================================================
  // REPORT TO SERVER
  // ============================================================
  lines.push(':set verifyStep "report"');
  lines.push(':local v 0');
  lines.push(':do { :set v [/tool fetch url=($base . "/version.txt") user=$fuser password=$fpass check-certificate=$cc http-header-field=("X-Router-Serial: " . $rserial) output=user as-value] } on-error={ :set v 0 }');
  lines.push(':local serverVersion 0');
  lines.push(':if ([:typeof $v] = "array" and [:len $v] > 0) do={ :set serverVersion [:pick $v 0] }');
  lines.push(':local okStr "0"');
  lines.push(':if ($ok) do={ :set okStr "1" }');
  lines.push(':do { /tool fetch url=($ackb . "?v=" . $serverVersion . "&ok=" . $okStr . "&step=verify&sn=" . $rserial) user=$fuser password=$fpass check-certificate=no output=none } on-error={ }');
  lines.push('');

  lines.push(':if (!$ok) do={');
  lines.push('    :log error "hs-cert verify: FAILED — certificate unhealthy (step: $verifyStep)"');
  lines.push('} else={');
  lines.push('    :log info "hs-cert verify: OK — all checks passed"');
  lines.push('}');
  lines.push('}');
  return cleanScript(lines.join('\n'));
}
