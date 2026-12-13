// Checks the dApp Store listing in dapp-store/ against Solana Mobile's published rules.
//
//   npm run store:check                       the listing text and images
//   npm run store:check -- --online           also open every link the portal will open
//   npm run store:check -- --apk <file.apk>   also the APK (needs the Android SDK's build-tools)
//
// The official publishing CLI (@solana-mobile/dapp-store-cli 1.0.1) has no check or dry run:
// it only uploads a new version of an app that already exists in the Publisher Portal, and
// that costs real SOL. So the rules are checked here instead, from
// https://docs.solanamobile.com/dapp-store/listing-page-guidelines and .../submit-new-app
// as read on 13 Dec 2026. Nothing is uploaded and no chain is touched.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..');
const STORE = join(ROOT, 'dapp-store');

const LIMITS = {
  name: 25,
  shortDescription: 50,
  icon: [512, 512],
  banner: [1200, 600],
  screenshots: { min: 4, max: 8, maxBytes: 3 * 1024 * 1024, minWidth: 1080 },
  apkBytes: 2 * 1024 ** 3,
} as const;

type Line = { ok: boolean; text: string };
const checks: Line[] = [];
const open: string[] = [];
const check = (ok: boolean, text: string) => checks.push({ ok, text });

/** Width, height and whether the picture can be see-through, from a PNG's header. */
function png(path: string) {
  const bytes = readFileSync(path);
  const isPng = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (!isPng) throw new Error(`${path} is not a PNG`);
  const colorType = bytes[25];
  // 4 and 6 carry an alpha channel; a tRNS chunk makes other types see-through too.
  const transparent = colorType === 4 || colorType === 6 || bytes.includes(Buffer.from('tRNS'));
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), transparent, bytes: bytes.length };
}

async function main() {
  const listing = JSON.parse(readFileSync(join(STORE, 'listing.json'), 'utf8'));
  const { app, media, publisher, release } = listing;

  // ── Text ─────────────────────────────────────────────────────────────────────────────
  check(app.name.length <= LIMITS.name, `App name "${app.name}" is ${app.name.length} characters (limit ${LIMITS.name})`);
  check(
    app.short_description.length <= LIMITS.shortDescription,
    `Short description is ${app.short_description.length} characters (limit ${LIMITS.shortDescription})`,
  );
  const long = app.long_description.join('\n\n');
  check(long.length >= 200, `Long description is written (${long.length} characters; no limit is published)`);
  check(release.whats_new.trim().length > 0, `"What's New" is written (${release.whats_new.length} characters)`);

  // ── Pictures ─────────────────────────────────────────────────────────────────────────
  const icon = png(join(STORE, media.icon));
  check(icon.width === LIMITS.icon[0] && icon.height === LIMITS.icon[1], `Icon is ${icon.width}×${icon.height} (must be 512×512)`);
  check(!icon.transparent, 'Icon has a background colour and no transparency');
  const banner = png(join(STORE, media.banner));
  check(
    banner.width === LIMITS.banner[0] && banner.height === LIMITS.banner[1],
    `Banner is ${banner.width}×${banner.height} (must be 1200×600)`,
  );
  const shots = (media.screenshots as string[]).map((file) => ({ file, ...png(join(STORE, file)) }));
  check(
    shots.length >= LIMITS.screenshots.min && shots.length <= LIMITS.screenshots.max,
    `${shots.length} screenshots (4 to 8 are asked for)`,
  );
  const [first] = shots;
  check(
    shots.every((shot) => shot.width === first.width && shot.height === first.height),
    `Every screenshot has the size of the first one (${first.width}×${first.height})`,
  );
  const ratio = first.width / first.height;
  check(
    Math.abs(ratio - 9 / 16) < 0.001 || Math.abs(ratio - 16 / 9) < 0.001,
    `Screenshots are ${ratio < 1 ? 'portrait 9:16' : 'landscape 16:9'}`,
  );
  check(Math.min(first.width, first.height) >= LIMITS.screenshots.minWidth, 'Screenshots are at least 1080 px on the short side');
  const heaviest = Math.max(...shots.map((shot) => shot.bytes));
  check(heaviest <= LIMITS.screenshots.maxBytes, `Largest screenshot is ${(heaviest / 1024).toFixed(0)} KB (limit 3 MB)`);
  const listed = new Set((media.screenshots as string[]).map((file) => file.split('/').pop()));
  const onDisk = readdirSync(join(STORE, 'assets', 'screenshots')).filter((file) => file.endsWith('.png'));
  check(onDisk.every((file) => listed.has(file)), 'Every file in assets/screenshots is named in the listing');

  // ── Links ────────────────────────────────────────────────────────────────────────────
  const links: [string, string][] = [
    ['Publisher website', publisher.website],
    ['App website', app.website],
    ['Terms of use', app.terms_of_use_url],
    ['Privacy policy', app.privacy_policy_url],
  ];
  for (const [label, url] of links) check(typeof url === 'string' && url.startsWith('https://'), `${label} is an HTTPS link`);
  if (process.argv.includes('--online')) {
    for (const [label, url] of links) {
      let status = 0;
      try {
        status = (await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20_000) })).status;
      } catch {
        status = 0;
      }
      check(status === 200, `${label} opens for anyone (${url} → ${status || 'no answer'})`);
    }
  } else {
    open.push('Links were not opened. Run with --online once the pages are pushed: the portal opens every one.');
  }

  // ── Decisions and the package name ───────────────────────────────────────────────────
  const appJson = JSON.parse(readFileSync(join(ROOT, 'app', 'app.json'), 'utf8')).expo;
  if (app.android_package !== appJson.android.package) {
    open.push(
      `Package name: the listing says ${app.android_package}, the app still builds as ${appJson.android.package}. ` +
        'It cannot be changed once the app exists in the portal, so it is applied to the app only after it is confirmed.',
    );
  } else {
    check(true, `Package name ${app.android_package} matches app/app.json`);
  }
  check(release.version_name === appJson.version, `Version ${release.version_name} matches app/app.json`);
  check(release.version_code === appJson.android.versionCode, `Version code ${release.version_code} matches app/app.json`);
  if (!publisher.type) open.push('Publisher profile: individual (identity check) or organization (company check).');
  if (!app.support_email) open.push('Support email address.');
  if (!app.contact_email) open.push('Contact email address.');

  // ── The APK ──────────────────────────────────────────────────────────────────────────
  const apkAt = process.argv.indexOf('--apk');
  if (apkAt === -1) {
    open.push('The release APK: signed with the release key, not debuggable, with arm64-v8a. Check it with --apk <file>.');
  } else {
    const apk = process.argv[apkAt + 1];
    const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? '';
    const tools = sdk && existsSync(join(sdk, 'build-tools')) ? join(sdk, 'build-tools', readdirSync(join(sdk, 'build-tools')).sort().pop()!) : '';
    if (!apk || !existsSync(apk)) {
      check(false, `APK not found: ${apk}`);
    } else if (!tools) {
      check(false, 'Android build-tools not found: set ANDROID_HOME (source ./env.sh)');
    } else {
      const badging = execFileSync(join(tools, 'aapt2'), ['dump', 'badging', apk], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      const pkg = /package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/.exec(badging);
      check(pkg?.[1] === app.android_package, `APK package is ${pkg?.[1]} (listing: ${app.android_package})`);
      check(Number(pkg?.[2]) === release.version_code, `APK version code is ${pkg?.[2]} (listing: ${release.version_code})`);
      check(!badging.includes('application-debuggable'), 'APK is not a debug build');
      const abis = /native-code: (.*)/.exec(badging)?.[1] ?? '';
      check(abis.includes("'arm64-v8a'"), `APK supports arm64-v8a (native code: ${abis.replace(/'/g, '') || 'none'})`);
      check(statSync(apk).size <= LIMITS.apkBytes, `APK is ${(statSync(apk).size / 1024 ** 2).toFixed(1)} MB (limit 2 GB)`);
      let signer = '';
      try {
        signer = execFileSync(join(tools, 'apksigner'), ['verify', '--print-certs', apk], { encoding: 'utf8' });
      } catch (error) {
        signer = String((error as { stdout?: string }).stdout ?? '');
      }
      // Newer build-tools print "V2 Signer: certificate DN: …", older ones "Signer #1 certificate DN: …".
      const subject = /Signer[^\n]*certificate DN: (.*)/.exec(signer)?.[1];
      check(!!subject, 'APK signature verifies');
      check(!!subject && !/CN=Android Debug/i.test(subject), `APK is signed with a release key, not the debug key (${subject ?? 'unsigned'})`);
      // The fingerprint is public (it is in every APK the key signs); the key itself is not in the repository.
      const expected = String(release.signing_certificate_sha256 ?? '').toLowerCase();
      const digest = /Signer[^\n]*certificate SHA-256 digest: ([0-9a-f]{64})/.exec(signer)?.[1];
      if (expected) {
        check(digest === expected, `APK is signed with the listing's release key (certificate SHA-256 ${digest?.slice(0, 16) ?? 'none'}…)`);
      } else {
        open.push('The release key: record its certificate SHA-256 as release.signing_certificate_sha256 in listing.json.');
      }
    }
  }

  // ── Report ───────────────────────────────────────────────────────────────────────────
  for (const line of checks) console.log(`${line.ok ? '  ok  ' : ' FAIL '} ${line.text}`);
  if (open.length) {
    console.log('\nStill open (none of these is a mistake in the listing):');
    for (const item of open) console.log(`  -  ${item}`);
  }
  const failed = checks.filter((line) => !line.ok).length;
  console.log(`\n${checks.length - failed} of ${checks.length} checks passed${open.length ? `, ${open.length} open` : ''}.`);
  process.exit(failed ? 1 : 0);
}

void main();
