'use strict';
/* HopeNoLie — local document readers (.txt .md .docx .fdx .fountain). Never touches the network. */
window.Candor = window.Candor || {};

Candor.Files = (() => {
  const { utf8, latin1 } = Candor.Util;
  const MAX_DOC = 15 * 1024 * 1024;
  const MAX_UNZIP = 40 * 1024 * 1024;

  const ext = (name) => { const m = /\.([a-z0-9]+)$/i.exec(name || ''); return m ? m[1].toLowerCase() : ''; };

  function decodeEntities(s) {
    return s
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeChar(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => safeChar(parseInt(d, 10)))
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  }
  function safeChar(c) { try { return String.fromCodePoint(c); } catch (_) { return ''; } }

  async function inflate(data, format, cap) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser can’t open compressed files offline. Please paste the text instead.');
    }
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream(format)).getReader();
    const chunks = []; let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > cap) {
        try { await reader.cancel(); } catch (_) {}
        chunks.forEach((c) => c.fill(0));
        throw new Error('This file expands to an unusually large size, so HopeNoLie stopped reading it for safety.');
      }
      chunks.push(value);
    }
    const out = new Uint8Array(total); let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.length; c.fill(0); }
    return out;
  }

  /* Minimal, bounded ZIP reader: finds one entry by name via the central directory. */
  async function zipEntry(b, wanted) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('This .docx file looks damaged or isn’t really a Word document.');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    for (let n = 0; n < count && p + 46 <= b.length; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const usize = dv.getUint32(p + 24, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const lho = dv.getUint32(p + 42, true);
      const name = latin1(b.subarray(p + 46, p + 46 + nlen));
      if (name === wanted) {
        if (usize > MAX_UNZIP) throw new Error('This document is unusually large once unpacked, so HopeNoLie stopped for safety.');
        if (lho + 30 > b.length) throw new Error('This .docx file looks damaged.');
        const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
        const data = b.subarray(start, start + csize);
        if (method === 0) return data.slice();
        if (method === 8) return inflate(data, 'deflate-raw', MAX_UNZIP);
        throw new Error('This .docx uses a compression method HopeNoLie can’t read. Please paste the text.');
      }
      p += 46 + nlen + xlen + clen;
    }
    throw new Error('No document text was found inside this .docx file.');
  }

  function docxXmlToText(xml) {
    const s = xml
      .replace(/<w:instrText[\s\S]*?<\/w:instrText>/g, '')   // field codes
      .replace(/<w:delText[\s\S]*?<\/w:delText>/g, '')       // tracked deletions
      .replace(/<w:tab\/>/g, '\t')
      .replace(/<w:(?:br|cr)\b[^>]*\/>/g, '\n')
      .replace(/<\/w:p>/g, '\u0001')
      .replace(/<[^>]+>/g, '');
    return decodeEntities(s).replace(/\u0001/g, '\n\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function fdxToText(xml) {
    const out = [];
    const re = /<Paragraph\b([^>]*)>([\s\S]*?)<\/Paragraph>/g;
    let m;
    while ((m = re.exec(xml))) {
      const type = (/Type="([^"]*)"/.exec(m[1]) || [])[1] || 'Action';
      const text = decodeEntities((m[2].match(/<Text\b[^>]*>([\s\S]*?)<\/Text>/g) || [])
        .map((t) => t.replace(/<[^>]+>/g, '')).join('')).trim();
      if (!text) continue;
      if (type === 'Scene Heading') out.push('', text.toUpperCase(), '');
      else if (type === 'Character') out.push('', text.toUpperCase());
      else if (type === 'Parenthetical') out.push(text.startsWith('(') ? text : `(${text})`);
      else if (type === 'Dialogue') out.push(text);
      else if (type === 'Transition') out.push('', text.toUpperCase(), '');
      else out.push('', text);
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  async function extractText(file) {
    if (file.size > MAX_DOC) throw new Error('That file is larger than 15 MB. Please paste the passage you want read.');
    const e = ext(file.name);
    const supported = ['txt', 'md', 'markdown', 'text', 'docx', 'fdx', 'fountain', ''];
    if (!supported.includes(e)) {
      throw new Error(e === 'pdf'
        ? 'PDFs can hide text in ways that distort the reading. Please copy the text and paste it in.'
        : `“.${e}” files aren’t supported. Try .txt, .md, .docx, .fdx or .fountain — or paste the text.`);
    }
    const box = await Candor.Vault.seal(new Uint8Array(await file.arrayBuffer()));
    return Candor.Vault.withOpened(box, async (bytes) => {
      if (e === 'docx') {
        const xml = await zipEntry(bytes, 'word/document.xml');
        try { return { text: docxXmlToText(utf8(xml)), kind: 'Word document' }; } finally { xml.fill(0); }
      }
      if (e === 'fdx') return { text: fdxToText(utf8(bytes)), kind: 'Final Draft script', genre: 'script' };
      if (e === 'fountain') return { text: utf8(bytes), kind: 'Fountain script', genre: 'script' };
      return { text: utf8(bytes), kind: 'Text file' };
    });
  }

  return { extractText, inflate, ext };
})();
