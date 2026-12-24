import assert from 'node:assert/strict';
import test from 'node:test';

import {
  decodeUploadedFilename,
  sanitizeDisplayFilename,
} from '../services/image-assets.service.js';

test('06: UTF-8 filenames decoded as latin1 are restored', () => {
  const utf8 = '青岛 项目（终稿）.md';
  const mojibake = Buffer.from(utf8, 'utf8').toString('latin1');
  assert.equal(decodeUploadedFilename(mojibake), utf8);
  assert.equal(sanitizeDisplayFilename(mojibake), utf8);

  const resume = 'résumé.txt';
  const resumeMojibake = Buffer.from(resume, 'utf8').toString('latin1');
  assert.equal(decodeUploadedFilename(resumeMojibake), resume);

  const flower = '花🌸.png';
  const flowerMojibake = Buffer.from(flower, 'utf8').toString('latin1');
  assert.equal(sanitizeDisplayFilename(flowerMojibake), flower);
});

test('06: already correct Unicode names and pure ASCII names are untouched', () => {
  assert.equal(decodeUploadedFilename('青岛 项目（终稿）.md'), '青岛 项目（终稿）.md');
  assert.equal(decodeUploadedFilename('plain-file.txt'), 'plain-file.txt');
  // 真正的 latin1 名称（不是 UTF-8 字节）不盲目转码
  assert.equal(decodeUploadedFilename('café.txt'), 'café.txt');
});

test('06: path segments, control characters and overlong names are sanitized', () => {
  assert.equal(sanitizeDisplayFilename('C:\\Users\\a\\恶意.txt'), '恶意.txt');
  assert.equal(sanitizeDisplayFilename('a\r\nb.txt'), 'ab.txt');
  assert.equal(sanitizeDisplayFilename('x'.repeat(400)).length, 255);
  assert.equal(sanitizeDisplayFilename(''), 'file');
});
