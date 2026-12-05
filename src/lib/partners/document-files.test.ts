import { describe, expect, it, vi } from 'vitest';

// No database is used: the pool is only created, never connected.
vi.hoisted(() => {
  process.env.DATABASE_URL ||= 'postgres://unused@127.0.0.1:1/unused';
  process.env.PARTNER_DOCS_KEY = 'test-key-that-is-at-least-32-characters-long';
});
import { cleanFileName, seal, sniffType, unseal } from './document-files';

describe('partner document files', () => {
  it('seals and opens a file, and refuses a changed one', () => {
    const plain = Buffer.from('%PDF-1.7 hello');
    const sealed = seal(plain);
    expect(sealed.includes(plain)).toBe(false);
    expect(unseal(sealed).equals(plain)).toBe(true);
    sealed[sealed.length - 1] ^= 1;
    expect(() => unseal(sealed)).toThrow();
  });
  it('knows the type from the bytes, not the name', () => {
    expect(sniffType(Buffer.from('%PDF-1.4'))).toBe('application/pdf');
    expect(sniffType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('image/png');
    expect(sniffType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(sniffType(Buffer.from('<html><script>'))).toBeNull();
  });
  it('cleans file names', () => {
    expect(cleanFileName('C:\\fakepath\\pan card.pdf')).toBe('pan card.pdf');
    expect(cleanFileName('../../etc/"x"\n.png')).toBe('x.png');
    expect(cleanFileName('')).toBe('document');
  });
});
