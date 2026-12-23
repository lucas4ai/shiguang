/**
 * Minimal `multipart/form-data` reader for the transcription route.
 *
 * Only what `POST /v1/audio/transcriptions` clients need: one file part plus
 * plain text fields (model / language / response_format). Parsing happens in
 * latin1 so binary audio survives the string round-trip byte for byte.
 */

export interface ParsedAudioForm {
  filename: string;
  mime_type: string;
  data: Buffer;
  fields: Record<string, string>;
}

function readBoundary(contentType: string): string {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  return (match?.[1] ?? match?.[2] ?? '').trim();
}

export function parseAudioMultipart(
  body: Buffer,
  contentType: string
): ParsedAudioForm | null {
  const boundary = readBoundary(contentType);
  if (!boundary) return null;

  const fields: Record<string, string> = {};
  let file: { filename: string; mime_type: string; data: Buffer } | null = null;

  for (const segment of body.toString('latin1').split(`--${boundary}`)) {
    const headerEnd = segment.indexOf('\r\n\r\n');
    if (headerEnd === -1) continue;

    const rawHeaders = segment.slice(0, headerEnd);
    let content = segment.slice(headerEnd + 4);
    if (content.endsWith('\r\n')) content = content.slice(0, -2);
    if (!content) continue;

    const disposition = /content-disposition:([^\r\n]*)/i.exec(rawHeaders)?.[1] ?? '';
    const name = /name="([^"]*)"/i.exec(disposition)?.[1] ?? '';
    const filename = /filename="([^"]*)"/i.exec(disposition)?.[1] ?? '';
    const mimeType = /content-type:\s*([^\r\n;]+)/i.exec(rawHeaders)?.[1]?.trim() ?? '';

    if (filename || name === 'file') {
      if (!file) file = { filename, mime_type: mimeType, data: Buffer.from(content, 'latin1') };
      continue;
    }
    if (name) fields[name] = Buffer.from(content, 'latin1').toString('utf8');
  }

  return file ? { ...file, fields } : null;
}
