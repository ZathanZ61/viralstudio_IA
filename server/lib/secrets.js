// Cofre de credenciais: AES-256-GCM. As chaves de API nunca ficam em texto puro em disco
// e nunca são devolvidas pela API (só uma máscara).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function writeFileAtomic(file, data, mode) {
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, data, mode ? { mode } : undefined);
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, file); return; }
    catch (e) { if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; }
  }
}

export function createSecrets(dataDir, passphrase = '') {
  fs.mkdirSync(dataDir, { recursive: true });
  const storeFile = path.join(dataDir, 'secrets.enc.json');
  const keyFile = path.join(dataDir, '.secret.key');

  let key;
  if (passphrase) {
    key = crypto.scryptSync(passphrase, 'viralstudio-ai/secrets/v1', 32);
  } else if (fs.existsSync(keyFile)) {
    key = Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'hex');
  } else {
    key = crypto.randomBytes(32);
    writeFileAtomic(keyFile, key.toString('hex'), 0o600);
  }
  if (key.length !== 32) throw new Error('Chave de criptografia inválida (esperado 32 bytes).');

  function readAll() {
    try {
      const obj = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
      return obj && typeof obj.items === 'object' ? obj : { v: 1, items: {} };
    } catch {
      return { v: 1, items: {} };
    }
  }
  function writeAll(obj) {
    writeFileAtomic(storeFile, JSON.stringify(obj), 0o600);
  }

  function encrypt(plain) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
    return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
  }
  function decrypt(item) {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(item.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(item.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(item.data, 'base64')), decipher.final()]).toString('utf8');
  }

  return {
    has(name) {
      return !!readAll().items[name];
    },
    get(name) {
      const item = readAll().items[name];
      if (!item) return null;
      try { return decrypt(item); } catch { return null; } // adulterado ou chave trocada
    },
    set(name, value) {
      const all = readAll();
      all.items[name] = encrypt(value);
      writeAll(all);
    },
    delete(name) {
      const all = readAll();
      delete all.items[name];
      writeAll(all);
    },
    mask(name) {
      const v = this.get(name);
      if (!v) return '';
      return v.length <= 8 ? '••••••••' : `••••••••${v.slice(-4)}`;
    },
    isReadable(name) {
      const item = readAll().items[name];
      if (!item) return true;
      try { decrypt(item); return true; } catch { return false; }
    },
  };
}
