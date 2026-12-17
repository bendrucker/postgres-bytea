import test from 'tape'
import { Readable } from 'node:stream'
import * as hegel from '@hegeldev/hegel'
import * as gs from '@hegeldev/hegel/generators'
import bytea from './index.js'

const { Encoder, Decoder } = bytea

// Bytes that are special to one of the formats: NUL, backslash, 'x', octal
// digits, the printable range edges, and high bytes.
const interesting = [0x00, 0x1f, 0x20, 0x30, 0x37, 0x38, 0x5c, 0x78, 0x7e, 0x7f, 0x80, 0xff]

const bytes = gs.oneOf(
  gs.binary({ maxSize: 200 }),
  gs.arrays(gs.sampledFrom(interesting), { maxSize: 50 }).map((values) => Uint8Array.from(values))
).map((array) => Buffer.from(array))

// What Postgres prints for a bytea value in a SELECT with bytea_output = hex (the default)
function renderHex (buffer) {
  return '\\x' + buffer.toString('hex')
}

// What Postgres prints for a bytea value in a SELECT with bytea_output = escape:
// backslash doubled, other bytes outside 0x20-0x7e as three octal digits
function renderEscape (buffer) {
  let output = ''
  for (const byte of buffer) {
    if (byte === 0x5c) {
      output += '\\\\'
    } else if (byte >= 0x20 && byte <= 0x7e) {
      output += String.fromCharCode(byte)
    } else {
      output += '\\' + byte.toString(8).padStart(3, '0')
    }
  }
  return output
}

// What COPY TO prints for a bytea value in text format: the hex output with its
// backslash escaped
function renderCopy (buffer) {
  return '\\\\x' + buffer.toString('hex')
}

// Split a buffer into chunks at arbitrary drawn offsets
function drawChunks (tc, buffer) {
  const offsets = tc.draw(gs.arrays(gs.integers({ minValue: 0, maxValue: buffer.length }), { maxSize: 8 }))
  const cuts = [...new Set([0, ...offsets, buffer.length])].sort((a, b) => a - b)
  const chunks = []
  for (let i = 1; i < cuts.length; i++) {
    chunks.push(buffer.subarray(cuts[i - 1], cuts[i]))
  }
  return chunks
}

async function pipeThrough (chunks, transform) {
  const output = []
  for await (const chunk of Readable.from(chunks).pipe(transform)) {
    output.push(Buffer.from(chunk))
  }
  return Buffer.concat(output)
}

function assertEqual (actual, expected, label) {
  if (!actual.equals(expected)) {
    throw new Error(`${label}: expected ${expected.toString('hex')}, got ${actual.toString('hex')}`)
  }
}

test('decode inverts Postgres hex output', (t) => {
  hegel.test((tc) => {
    const input = tc.draw(bytes)
    assertEqual(bytea.decode(renderHex(input)), input, 'decode')
  })
  t.end()
})

test('decode inverts Postgres escape output', (t) => {
  hegel.test((tc) => {
    const input = tc.draw(bytes)
    assertEqual(bytea.decode(renderEscape(input)), input, 'decode')
  })
  t.end()
})

test('Encoder output matches COPY TO text format for any chunking', async () => {
  await hegel.testAsync(async (tc) => {
    const input = tc.draw(bytes)
    const output = await pipeThrough(drawChunks(tc, input), new Encoder())
    if (output.toString() !== renderCopy(input)) {
      throw new Error(`expected ${renderCopy(input)}, got ${output.toString()}`)
    }
  })
})

test('Decoder output for any chunking equals one-shot decoding', async () => {
  await hegel.testAsync(async (tc) => {
    const input = tc.draw(bytes)
    const encoded = Buffer.from(renderCopy(input))
    const oneShot = await pipeThrough([encoded], new Decoder())
    assertEqual(oneShot, input, 'one-shot')
    assertEqual(await pipeThrough(drawChunks(tc, encoded), new Decoder()), oneShot, 'chunked')
  })
})

test('Encoder then Decoder round trips any chunked input', async () => {
  await hegel.testAsync(async (tc) => {
    const input = tc.draw(bytes)
    const encoded = await pipeThrough(drawChunks(tc, input), new Encoder())
    assertEqual(await pipeThrough(drawChunks(tc, encoded), new Decoder()), input, 'round trip')
  })
})
