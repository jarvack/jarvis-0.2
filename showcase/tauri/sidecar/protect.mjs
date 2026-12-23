// The Protection page: Windows' own antivirus, run from here. Jarvis has no virus scanner of his own, on purpose: Microsoft
// Defender is already on the PC, knows new viruses within hours, and gets to look where an app can't. This asks it how it's
// doing, starts scans, and says what it found. Every command below is fixed; a file's path is handed over in the
// environment, never written into one.
const J = ' | ConvertTo-Json -Compress -Depth 3';
export const SCRIPTS = {
  status: `$m = $null; try { $m = Get-MpComputerStatus -ErrorAction Stop | Select-Object AMServiceEnabled,AntivirusEnabled,RealTimeProtectionEnabled,AMRunningMode,AntivirusSignatureAge,QuickScanAge,FullScanAge,@{n='quick';e={ if ($_.QuickScanEndTime) { [DateTimeOffset]::new($_.QuickScanEndTime).ToUnixTimeMilliseconds() } }} } catch {}; $o = @(try { Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct -ErrorAction Stop | ForEach-Object { @{ name = $_.displayName; state = $_.productState } } } catch {}); @{ mp = $m; av = $o }${J}`,
  threats: `$n = @{}; try { Get-MpThreat -ErrorAction Stop | ForEach-Object { $n[[string]$_.ThreatID] = $_.ThreatName } } catch {}; @(try { Get-MpThreatDetection -ErrorAction Stop | Sort-Object InitialDetectionTime -Descending | Select-Object -First 20 | ForEach-Object { @{ id = [string]$_.DetectionID; name = $n[[string]$_.ThreatID]; at = [DateTimeOffset]::new($_.InitialDetectionTime).ToUnixTimeMilliseconds(); ok = [bool]$_.ActionSuccess; status = [int]$_.ThreatStatusID; where = [string](@($_.Resources) | Select-Object -First 1) } } } catch {})${J}`,
  quick: `try { Start-MpScan -ScanType QuickScan -ErrorAction Stop; 'ok' } catch { 'failed: ' + $_.Exception.Message }`,
  path: `try { Start-MpScan -ScanType CustomScan -ScanPath $env:JARVIS_SCAN -ErrorAction Stop; 'ok' } catch { 'failed: ' + $_.Exception.Message }`,
  update: `try { Update-MpSignature -ErrorAction Stop; 'ok' } catch { 'failed: ' + $_.Exception.Message }`,
};
const DAY = 864e5, list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]), tidy = (v, n = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const never = (n) => n == null || n > 60000;
/** Another antivirus that's switched on (its second byte says so), by name. */
export const otherAntivirus = (av) => list(av).filter((a) => !/defender/i.test(a?.name) && ((Number(a?.state) >> 12) & 0xf) === 1).map((a) => tidy(a.name, 60))[0] ?? null;

/** What Windows answered → { ok, line, problems, other }. */
export function readStatus(raw) {
  const m = raw?.mp ?? null, other = otherAntivirus(raw?.av), problems = [];
  if (other) return { ok: true, other, canScan: false, line: `${other} is protecting this PC.`, problems, scanned: null };
  if (!m) return { ok: false, unknown: true, other: null, canScan: false, line: 'Windows wouldn’t say how its antivirus is doing.', problems: ['Open Windows Security to check.'], scanned: null };
  const on = m.AMServiceEnabled !== false && m.AntivirusEnabled !== false;
  if (!on) problems.push('Microsoft Defender is switched off, and nothing else is protecting this PC.');
  else if (m.RealTimeProtectionEnabled === false) problems.push('Real-time protection is off, so new files aren’t being checked as they arrive.');
  if (on && !never(m.AntivirusSignatureAge) && m.AntivirusSignatureAge > 7) problems.push(`What it knows about viruses is ${m.AntivirusSignatureAge} days old.`);
  const scanned = Number(m.quick) > 0 ? Number(m.quick) : null;
  return { ok: !problems.length, other: null, canScan: on, stale: on && m.AntivirusSignatureAge > 7 && !never(m.AntivirusSignatureAge), line: problems.length ? problems[0] : 'This PC is protected.', problems, scanned };
}
/** Status 2 to 4: cleaned, quarantined or removed. 6: they allowed it. The rest are still there, or it couldn't tell. */
export const readThreats = (raw) => list(raw).filter((t) => t?.id || t?.name).map((t) => ({ id: tidy(t.id, 60), name: tidy(t.name, 90) || 'Something it didn’t name', at: Number(t.at) || 0, state: t.status === 6 ? 'allowed' : [2, 3, 4].includes(t.status) && t.ok !== false ? 'gone' : 'there', where: tidy(String(t.where ?? '').replace(/^\w+:_?/, ''), 200) }));

/** run(script, env) → what PowerShell printed. tell(): something changed. say(text, bad): the outcome of a scan. */
export function createProtection({ run, tell = () => {}, say = () => {}, now = Date.now }) {
  let status = null, threats = [], scan = null, error = null, checking = null;
  const parse = (t) => { try { return JSON.parse(t || 'null'); } catch { return null; } };
  const check = () => (checking ??= (async () => {
    try { status = readStatus(parse(await run(SCRIPTS.status))); threats = readThreats(parse(await run(SCRIPTS.threats))); error = null; }
    catch (e) { error = tidy(e?.message ?? e); } finally { checking = null; tell(); }
  })());
  async function start(kind, path = '', name = '') {
    if (scan) throw new Error('A scan is already running.');
    if (!status) await check();
    if (status?.other) throw new Error(`${status.other} is this PC’s antivirus, so scans start from its own window.`);
    if (!status?.canScan) throw new Error('Microsoft Defender is off, so there’s nothing to scan with. Open Windows Security to turn it on.');
    const had = new Set(threats.map((t) => `${t.id}:${t.at}`)); scan = { kind, name, at: now() }; tell();
    try {
      const out = String(await run(SCRIPTS[kind], { JARVIS_SCAN: path }) ?? '').trim(), took = now() - scan.at; await check();
      if (!/(^|\s)ok$/.test(out)) throw new Error(/0x800106ba|denied|privilege/i.test(out) ? 'Windows wouldn’t let me start it. Open Windows Security and press Quick scan there.' : `The scan didn’t run. ${tidy(out.replace(/^failed:\s*/, ''), 160)}`);
      const found = threats.filter((t) => !had.has(`${t.id}:${t.at}`)), left = found.filter((t) => t.state === 'there');
      const what = kind === 'path' ? name || 'That' : 'Your PC';
      const line = !found.length ? `${what} came back clean, sir.` : `${found.length === 1 ? `It found one thing, ${found[0].name}` : `It found ${found.length} things`}. ${left.length ? 'It still needs you: open Windows Security to deal with it.' : 'It’s been dealt with.'}`;
      say(line, found.length > 0); return { line, found, took };
    } finally { scan = null; tell(); }
  }
  return {
    state: () => ({ status, threats, scan, error, checking: !!checking }), check,
    quick: () => start('quick'), file: (path, name) => start('path', path, name),
    async update() { const out = String(await run(SCRIPTS.update) ?? ''); await check(); if (!/ok\s*$/.test(out)) throw new Error('It didn’t update. Windows Update does it too.'); },
    /** A few words for the AI and for saying aloud. */
    text() { if (!status) return error ?? 'Not checked yet.'; const there = threats.filter((t) => t.state === 'there'); return [status.line, ...status.problems.slice(1), scan ? 'A scan is running.' : status.scanned ? `Last quick scan ${Math.floor((now() - status.scanned) / DAY) || 'less than a'} day${Math.floor((now() - status.scanned) / DAY) > 1 ? 's' : ''} ago.` : '', there.length ? `${there.length} found and not dealt with.` : threats.length ? 'Nothing waiting for you.' : 'Nothing found lately.'].filter(Boolean).join(' '); },
  };
}

/** "Scan for viruses" → { do: 'protect', what }. */
export function protectCommand(t) {
  if (/^(?:(?:do|run|start) (?:a |an )?)?(?:virus|antivirus|anti virus|malware|security|quick) scan$|^(?:scan|check)(?: (?:my |the |this )?(?:pc|computer|system))? for (?:any )?(?:viruses|virus|malware)$|^scan (?:my |the |this )?(?:pc|computer)$/.test(t)) return { do: 'protect', what: 'quick' };
  if (/^scan (?:my |the )?downloads(?: folder)?(?: for (?:viruses|malware))?$/.test(t)) return { do: 'protect', what: 'downloads' };
  if (/^(?:am i|is my (?:pc|computer)|is this (?:pc|computer)) (?:protected|safe|clean|infected)$|^do i have (?:a |any )?(?:virus|viruses|malware)$/.test(t)) return { do: 'protect', what: 'status' };
  return null;
}
