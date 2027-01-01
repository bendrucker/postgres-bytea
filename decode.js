'use strict'

module.exports = byteaToBinary

function byteaToBinary (input) {
  if (/^\\x/.test(input)) {
    return byteaHexFormatToBinary(input)
  }
  return byteaEscapeFormatToBinary(input)
}

function byteaHexFormatToBinary (input) {
  return Buffer.from(input.substr(2), 'hex')
}

function byteaEscapeFormatToBinary (input) {
  let output = ''
  let i = 0
  while (i < input.length) {
    if (input[i] !== '\\') {
      output += input[i]
      ++i
    } else {
      if (/[0-7]{3}/.test(input.substr(i + 1, 3))) {
        output += String.fromCharCode(parseInt(input.substr(i + 1, 3), 8))
        i += 4
      } else if (input[i + 1] === '\\') {
        output += '\\'
        i += 2
      } else {
        // A backslash with neither an octal escape nor a second backslash after it is malformed.
        // Treat it as a literal backslash and consume it, instead of leaving i unmoved forever.
        output += '\\'
        i += 1
      }
    }
  }
  return Buffer.from(output, 'binary')
}
