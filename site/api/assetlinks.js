// Serves /.well-known/assetlinks.json (see vercel.json).
// Mobile Wallet Adapter wallets verify the app through this file, and the
// verifier they use accepts only the exact type "application/json". Vercel
// serves static .json files as "application/json; charset=utf-8", so the
// file is sent from here instead, with the header set exactly.
const body = `[
  {
    "relation": [
      "delegate_permission/common.handle_all_urls",
      "delegate_permission/common.get_login_creds"
    ],
    "target": {
      "namespace": "android_app",
      "package_name": "io.github.siriuslabsdev.guarded",
      "sha256_cert_fingerprints": [
        "15:96:82:BF:4B:57:64:7D:67:89:09:EB:9D:F3:42:CC:E4:9C:B0:7E:F6:9F:84:2B:5E:1C:8D:74:A0:1B:DC:22"
      ]
    }
  }
]\n`;

module.exports = (req, res) => {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.end(body);
};
