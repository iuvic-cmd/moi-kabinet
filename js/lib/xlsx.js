/**
 * xlsx.js — чтение и запись .xlsx без зависимостей (один лист).
 */
(function (global) {
    const enc = new TextEncoder(), dec = new TextDecoder();
    const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
    const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
    const le = (n, size) => Array.from({ length: size }, (_, i) => (n >>> (8 * i)) & 255);
    // ZIP без сжатия
    function zip(files) {
        const parts = [], central = []; let off = 0;
        files.forEach(([name, text]) => {
            const n = enc.encode(name), d = enc.encode(text), crc = crc32(d);
            const common = [...le(20, 2), ...le(0x800, 2), ...le(0, 2), ...le(0, 4), ...le(crc, 4), ...le(d.length, 4), ...le(d.length, 4), ...le(n.length, 2), ...le(0, 2)];
            const local = new Uint8Array([...le(0x04034b50, 4), ...common]);
            parts.push(local, n, d);
            central.push(new Uint8Array([...le(0x02014b50, 4), ...le(20, 2), ...common, ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 4), ...le(off, 4)]), n);
            off += local.length + n.length + d.length;
        });
        const size = central.reduce((s, x) => s + x.length, 0);
        const end = new Uint8Array([...le(0x06054b50, 4), ...le(0, 4), ...le(files.length, 2), ...le(files.length, 2), ...le(size, 4), ...le(off, 4), ...le(0, 2)]);
        const all = [...parts, ...central, end], out = new Uint8Array(all.reduce((s, x) => s + x.length, 0));
        let p = 0; all.forEach(x => { out.set(x, p); p += x.length; });
        return out;
    }
    async function unzip(buf) {
        const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
        let e = b.length - 22;
        while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
        if (e < 0) throw new Error("Это не файл .xlsx (старый формат .xls пересохраните как .xlsx или CSV)");
        const out = {}; let p = v.getUint32(e + 16, true);
        for (let i = 0, n = v.getUint16(e + 10, true); i < n; i++) {
            const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), skip = v.getUint16(p + 30, true) + v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
            const name = dec.decode(b.subarray(p + 46, p + 46 + nl));
            const start = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true), data = b.subarray(start, start + size);
            if (/^xl\/(workbook\.xml|sharedStrings\.xml|worksheets\/.*\.xml)$/.test(name))
                out[name] = method === 0 ? dec.decode(data) : await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
            p += 46 + nl + skip;
        }
        return out;
    }
    const xml = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const unxml = s => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (m, c) =>
        c[0] === "#" ? String.fromCodePoint(c[1].toLowerCase() === "x" ? parseInt(c.slice(2), 16) : +c.slice(1)) : { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[c.toLowerCase()]);
    const colName = i => (i >= 26 ? colName(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + i % 26);
    const colIndex = ref => [...ref.replace(/\d+/g, "")].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;

    // rows: массив массивов (строки и числа)
    function write(rows) {
        const sheet = rows.map((r, i) => `<row r="${i + 1}">` + r.map((x, j) => {
            const ref = colName(j) + (i + 1);
            return typeof x === "number" && isFinite(x) ? `<c r="${ref}"><v>${x}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(x == null ? "" : x)}</t></is></c>`;
        }).join("") + "</row>").join("");
        const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
        return zip([
            ["[Content_Types].xml", H + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
            ["_rels/.rels", H + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
            ["xl/workbook.xml", H + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheets><sheet name="Данные" sheetId="1" r:id="rId1"/></sheets></workbook>`],
            ["xl/_rels/workbook.xml.rels", H + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`],
            ["xl/worksheets/sheet1.xml", H + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet}</sheetData></worksheet>`]
        ]);
    }
    async function read(buf) {
        const f = await unzip(buf);
        const texts = s => (s.match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).map(t => unxml(t.replace(/^<t[^>]*>|<\/t>$/g, ""))).join("");
        const shared = (f["xl/sharedStrings.xml"] || "").match(/<si>[\s\S]*?<\/si>/g) || [];
        const name = Object.keys(f).filter(k => k.startsWith("xl/worksheets/")).sort()[0];
        if (!name) throw new Error("В файле нет листов");
        const rows = [];
        (f[name].match(/<row[\s>][\s\S]*?<\/row>/g) || []).forEach(row => {
            const out = [];
            (row.match(/<c\s[^>]*?(\/>|>[\s\S]*?<\/c>)/g) || []).forEach(c => {
                const ref = (c.match(/\sr="([A-Z]+\d+)"/) || [])[1], t = (c.match(/\st="(\w+)"/) || [])[1];
                const v = (c.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
                out[ref ? colIndex(ref) : out.length] = t === "s" ? texts(shared[+v] || "") : t === "inlineStr" ? texts(c) : v === undefined ? "" : unxml(v);
            });
            rows.push(Array.from(out, x => x === undefined ? "" : x));
        });
        return rows.filter(r => r.some(x => String(x).trim()));
    }
    global.Xlsx = { read, write };
})(window);
