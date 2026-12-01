const https = require('https');
const fs = require('fs');
const path = require('path');

const DROP = path.join(__dirname, 'assets', 'drop');
const ICON_BASE = 'https://raw.githubusercontent.com/colobot/colobot-data/dev/icons/';
const TEX_BASE = 'https://raw.githubusercontent.com/colobot/colobot-data/dev/textures/';
const API_TEX = 'https://api.github.com/repos/colobot/colobot-data/contents/textures?ref=dev';
const API_ICONS = 'https://api.github.com/repos/colobot/colobot-data/contents/icons?ref=dev';

fs.mkdirSync(DROP, { recursive: true });

function fetchBuffer(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Colobot-Asset-Downloader', Accept: '*/*' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        fetchBuffer(res.headers.location).then(resolve, reject);
        return;
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode || 0, buf });
      });
    });
    req.on('error', reject);
  });
}

async function downloadFirst(candidates, localName) {
  const out = path.join(DROP, localName);
  for (const remote of candidates) {
    const url = remote.startsWith('http') ? remote : ICON_BASE + remote;
    try {
      const { status, buf } = await fetchBuffer(url);
      if (status === 200 && buf.length > 1000) {
        fs.writeFileSync(out, buf);
        return { local: localName, remote, bytes: buf.length, ok: true };
      }
      console.log(`FALLBACK/SKIP ${remote} status=${status} bytes=${buf.length}`);
    } catch (e) {
      console.log(`ERROR ${remote}: ${e.message}`);
    }
  }
  return { local: localName, remote: candidates.join('|'), bytes: 0, ok: false };
}

async function main() {
  const results = [];
  const fallbacks = [];

  const iconMap = [
    [['human.png'], 'humano.png'],
    [['botgr.png', 'botgc.png', 'botgs.png'], 'robot_grabber.png'],
    [['botfr.png', 'botfc.png', 'botsr.png'], 'robot_shooter.png'],
    [['convert.png'], 'convertidor.png'],
    [['factory.png'], 'fabrica.png'],
    [['radar.png'], 'radar.png'],
    [['derrick.png'], 'derrick.png'],
    [['tower.png'], 'torre_defensa.png'],
    [['research.png'], 'investigacion.png'],
    [['power.png'], 'planta_energia.png'],
    [['energy.png'], 'celda_energia.png'],
    [['base.png'], 'nave.png'],
    [['titanore.png'], 'mineral_titanio.png'],
    [['titan.png', 'titanium.png', 'titanin.png', 'metal.png'], 'titanio.png'],
    [['uranore.png'], 'mineral_uranio.png'],
    [['ant.png'], 'hormiga.png'],
    [['spider.png'], 'arana.png'],
  ];

  for (const [cands, local] of iconMap) {
    const r = await downloadFirst(cands, local);
    results.push(r);
    if (r.ok && cands[0] !== r.remote) {
      fallbacks.push(`${local}: ${cands[0]} 404 -> used ${r.remote}`);
    }
    console.log(r.ok ? `OK ${r.local} (${r.bytes} bytes) from ${r.remote}` : `FAIL ${r.local}`);
  }

  // Terrain textures
  const texMap = [
    [['green01.png'], 'suelo.png'],
    [['green02.png'], 'suelo_alt.png'],
    [['dirty08.png', 'dirty01.png', 'rock01.png', 'dirt01.png'], 'roca.png'],
  ];
  for (const [cands, local] of texMap) {
    const urls = cands.map((c) => TEX_BASE + c);
    const r = await downloadFirst(urls, local);
    // downloadFirst prepends ICON_BASE for non-http — we passed full URLs
    results.push(r);
    if (r.ok && !urls[0].endsWith(r.remote.replace(TEX_BASE, '')) && cands[0] !== path.basename(r.remote)) {
      fallbacks.push(`${local}: tried ${cands.join(',')} -> used ${r.remote}`);
    }
    if (r.ok && cands[0] !== path.basename(String(r.remote).replace(TEX_BASE, ''))) {
      const used = path.basename(String(r.remote));
      if (used !== cands[0]) fallbacks.push(`${local}: ${cands[0]} -> used ${used}`);
    }
    console.log(r.ok ? `OK ${r.local} (${r.bytes} bytes) from ${r.remote}` : `FAIL ${r.local}`);
  }

  // Water texture from API listing
  let aguaDone = false;
  try {
    const { status, buf } = await fetchBuffer(API_TEX);
    if (status === 200) {
      const list = JSON.parse(buf.toString('utf8'));
      const names = list.filter((x) => x.type === 'file').map((x) => x.name);
      const waterish = names.filter((n) => /water|sea|lake|ocean|aqua|wet/i.test(n));
      console.log('WATER_CANDIDATES=' + JSON.stringify(waterish));
      const tryList = waterish.length
        ? waterish
        : names.filter((n) => /^effect00\.png$/i.test(n)).concat(['effect00.png']);
      for (const name of tryList) {
        const r = await downloadFirst([TEX_BASE + name], 'agua.png');
        results.push(r);
        if (r.ok) {
          aguaDone = true;
          if (!waterish.length) fallbacks.push(`agua.png: no water texture; used ${name}`);
          else if (name !== waterish[0]) fallbacks.push(`agua.png: used ${name}`);
          console.log(`OK agua.png (${r.bytes} bytes) from ${name}`);
          break;
        }
      }
    }
  } catch (e) {
    console.log('TEX_API_ERROR ' + e.message);
  }
  if (!aguaDone) {
    const r = await downloadFirst([TEX_BASE + 'effect00.png'], 'agua.png');
    results.push(r);
    if (r.ok) {
      fallbacks.push('agua.png: used effect00.png placeholder');
      console.log(`OK agua.png (${r.bytes} bytes) from effect00.png`);
    } else {
      console.log('SKIP agua.png (no suitable texture)');
      results.push({ local: 'agua.png', remote: 'skipped', bytes: 0, ok: false });
    }
  }

  // Verify
  console.log('---VERIFY---');
  const saved = [];
  for (const r of results) {
    const p = path.join(DROP, r.local);
    if (fs.existsSync(p)) {
      const st = fs.statSync(p);
      const ok = st.size > 1000;
      console.log(`${ok ? 'PASS' : 'SMALL'} ${r.local} ${st.size}`);
      saved.push({ name: r.local, size: st.size, ok, remote: r.remote });
    } else {
      console.log(`MISSING ${r.local}`);
      saved.push({ name: r.local, size: 0, ok: false, remote: r.remote });
    }
  }

  const report = { saved, fallbacks };
  fs.writeFileSync(path.join(__dirname, '_download_report.json'), JSON.stringify(report, null, 2));
  console.log('FALLBACKS:');
  fallbacks.forEach((f) => console.log('  ' + f));
  console.log('DONE');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
