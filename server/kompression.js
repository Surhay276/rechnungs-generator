// Kompression ohne Zusatzpaket (node:zlib) für Antworten, die nicht schon komprimiert sind:
// API-JSON, Dateien der Gratis-App (web/, shared/) und HTML. Konto-HTML/JS/CSS kommen schon
// vorkomprimiert aus server/konto-assets.js (Content-Encoding gesetzt) und werden übersprungen.
// Hinter LiteSpeed (Hostinger) schadet das nicht: eine schon kodierte Antwort reicht der Proxy durch.
import { pipeline } from 'node:stream';
import zlib from 'node:zlib';
import { waehleKodierung } from './konto-assets.js';

const MIN_BYTES = 1024;
const TEXT_TYP = /^(?:text\/|application\/(?:json|javascript|xml|manifest\+json)|image\/svg\+xml)/i;

function laenge(payload, reply) {
  if (typeof payload === 'string') return Buffer.byteLength(payload);
  if (Buffer.isBuffer(payload)) return payload.length;
  const kopf = Number(reply.getHeader('content-length'));
  return Number.isFinite(kopf) && kopf > 0 ? kopf : Infinity;
}

/** onSend-Hook: komprimiert passende Antworten mit Brotli (schnelle Stufe) oder gzip. */
export async function kompressionHook(request, reply, payload) {
  if (payload == null || request.method === 'HEAD') return payload;
  const status = reply.statusCode;
  if (status === 204 || status === 206 || status === 304 || status < 200) return payload;
  if (reply.getHeader('content-encoding')) return payload;
  if (!TEXT_TYP.test(String(reply.getHeader('content-type') ?? ''))) return payload;
  const istStrom = typeof payload.pipe === 'function';
  if (!istStrom && typeof payload !== 'string' && !Buffer.isBuffer(payload)) return payload;
  const vary = String(reply.getHeader('vary') ?? '');
  if (!/accept-encoding/i.test(vary)) reply.header('Vary', vary ? `${vary}, Accept-Encoding` : 'Accept-Encoding');
  if (laenge(payload, reply) < MIN_BYTES) return payload;
  const art = waehleKodierung(request.headers['accept-encoding']);
  if (!art) return payload;
  reply.header('Content-Encoding', art);
  reply.removeHeader('content-length');
  // Validatoren der unkomprimierten Datei passen nicht mehr bytegenau: schwaches ETag
  const etag = reply.getHeader('etag');
  if (typeof etag === 'string' && !etag.startsWith('W/')) reply.header('ETag', `W/${etag}`);
  if (!istStrom) {
    const buf = typeof payload === 'string' ? Buffer.from(payload) : payload;
    return art === 'br'
      ? zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length } })
      : zlib.gzipSync(buf, { level: 6 });
  }
  const packer = art === 'br'
    ? zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } })
    : zlib.createGzip({ level: 6 });
  return pipeline(payload, packer, () => { /* Fehler beendet die Antwort, Fastify protokolliert */ });
}
