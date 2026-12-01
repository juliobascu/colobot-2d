/**
 * Carga assets desde assets/manifest.json.
 * Preferimos SVG (más limpios). draw() aplica bob/pulse.
 */
export class AssetManager {
  constructor() {
    this.manifest = null;
    this.images = new Map();
    this.ready = false;
    this.time = 0;
  }

  async load(manifestUrl = 'assets/manifest.json') {
    const res = await fetch(manifestUrl);
    this.manifest = await res.json();
    const jobs = [];

    const walk = (group, groupName) => {
      for (const [key, entry] of Object.entries(group)) {
        if (!entry || typeof entry !== 'object' || !entry.src) continue;
        jobs.push(this.#loadImage(`${groupName}.${key}`, entry));
      }
    };

    walk(this.manifest.tiles || {}, 'tiles');
    walk(this.manifest.units || {}, 'units');
    walk(this.manifest.buildings || {}, 'buildings');
    walk(this.manifest.items || {}, 'items');
    walk(this.manifest.aliens || {}, 'aliens');

    await Promise.all(jobs);
    this.ready = true;
    return this.manifest;
  }

  #exists(url) {
    return fetch(url, { method: 'HEAD' })
      .then((r) => r.ok)
      .catch(() => false);
  }

  async #loadImage(id, entry) {
    // Preferir PNG nuevo (src) sobre SVG fallback
    const candidates = [...new Set([entry.src, entry.fallbackSrc].filter(Boolean))];

    let url = null;
    for (const c of candidates) {
      // eslint-disable-next-line no-await-in-loop
      if (await this.#exists(c)) {
        url = c;
        break;
      }
    }
    if (!url) {
      this.images.set(id, { img: null, entry, ok: false });
      return;
    }

    await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        this.images.set(id, { img, entry, ok: true, url });
        resolve();
      };
      img.onerror = () => {
        this.images.set(id, { img: null, entry, ok: false });
        resolve();
      };
      img.src = url;
    });
  }

  getEntry(group, key) {
    return this.manifest?.[group]?.[key] || null;
  }

  getUi() {
    return (
      this.manifest?.ui || {
        panelBg: '#0f1419ee',
        accent: '#39ff14',
        danger: '#ff5252',
        text: '#e8eef4',
        muted: '#8b9aab',
      }
    );
  }

  draw(ctx, group, key, x, y, size = null, rotation = 0, animT = null, flipH = false) {
    const packed = this.images.get(`${group}.${key}`);
    const entry = packed?.entry || this.getEntry(group, key);
    const s = size ?? entry?.size ?? 32;
    ctx.imageSmoothingEnabled = true;

    ctx.save();
    ctx.translate(x, y);
    if (rotation) ctx.rotate(rotation);
    if (flipH) ctx.scale(-1, 1);

    if (packed?.ok && packed.img) {
      ctx.drawImage(packed.img, -s / 2, -s / 2, s, s);
    } else {
      ctx.fillStyle = entry?.fallback || '#ff00ff';
      ctx.fillRect(-s / 2, -s / 2, s, s);
      ctx.fillStyle = '#000';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(key.slice(0, 4), 0, 3);
    }
    ctx.restore();
  }

  drawTile(ctx, key, px, py, tileSize, animT = 0) {
    ctx.imageSmoothingEnabled = false;
    const packed = this.images.get(`tiles.${key}`);
    const entry = packed?.entry || this.getEntry('tiles', key);
    if (packed?.ok && packed.img) {
      ctx.drawImage(packed.img, px, py, tileSize, tileSize);
      if (key === 'water') {
        ctx.save();
        ctx.globalAlpha = 0.15 + Math.sin(animT * 2 + px * 0.05) * 0.08;
        ctx.fillStyle = '#4fc3f7';
        ctx.fillRect(px, py + ((animT * 12 + py) % tileSize), tileSize, 3);
        ctx.restore();
      }
    } else {
      ctx.fillStyle = entry?.fallback || '#333';
      ctx.fillRect(px, py, tileSize, tileSize);
    }
  }
}
