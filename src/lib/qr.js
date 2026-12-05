/* QR Code byte mode、糾錯等級 M、版本 1–10。規格表來自 ISO/IEC 18004 的公開區塊參數。 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.AniPlusQr = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  var SPEC = {
    1: { ecc: 10, g1: [1, 16], g2: [0, 0] },
    2: { ecc: 16, g1: [1, 28], g2: [0, 0] },
    3: { ecc: 26, g1: [1, 44], g2: [0, 0] },
    4: { ecc: 18, g1: [2, 32], g2: [0, 0] },
    5: { ecc: 24, g1: [2, 43], g2: [0, 0] },
    6: { ecc: 16, g1: [4, 27], g2: [0, 0] },
    7: { ecc: 18, g1: [4, 31], g2: [0, 0] },
    8: { ecc: 22, g1: [2, 38], g2: [2, 39] },
    9: { ecc: 22, g1: [3, 36], g2: [2, 37] },
    10: { ecc: 26, g1: [4, 43], g2: [1, 44] }
  };
  var ALIGN = {
    1: [],
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34],
    7: [6, 22, 38],
    8: [6, 24, 42],
    9: [6, 26, 46],
    10: [6, 28, 50]
  };

  var EXP = new Uint8Array(512);
  var LOG = new Uint8Array(256);
  (function initField() {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();

  function mul(a, b) {
    if (!a || !b) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGenerator(nsym) {
    var gen = [1];
    for (var i = 0; i < nsym; i++) {
      var next = new Array(gen.length + 1).fill(0);
      for (var j = 0; j < gen.length; j++) {
        next[j] ^= gen[j];
        next[j + 1] ^= mul(gen[j], EXP[i]);
      }
      gen = next;
    }
    return gen;
  }

  function rsRemainder(data, nsym) {
    var gen = rsGenerator(nsym);
    var res = new Array(data.length + nsym).fill(0);
    for (var i = 0; i < data.length; i++) res[i] = data[i];
    for (var k = 0; k < data.length; k++) {
      var coef = res[k];
      if (!coef) continue;
      for (var j = 0; j < gen.length; j++) res[k + j] ^= mul(gen[j], coef);
    }
    return res.slice(data.length);
  }

  function dataCapacity(version) {
    var spec = SPEC[version];
    return spec.g1[0] * spec.g1[1] + spec.g2[0] * spec.g2[1];
  }

  function bytesOf(text) {
    return new TextEncoder().encode(String(text));
  }

  function chooseVersion(length) {
    for (var version = 1; version <= 10; version++) {
      var countBits = version < 10 ? 8 : 16;
      var overhead = Math.ceil((4 + countBits) / 8) + 1;
      if (length + overhead <= dataCapacity(version)) return version;
    }
    return 0;
  }

  function pushBits(bits, value, length) {
    for (var i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  }

  function encodeData(payload, version) {
    var capacity = dataCapacity(version) * 8;
    var bits = [];
    pushBits(bits, 0b0100, 4);
    pushBits(bits, payload.length, version < 10 ? 8 : 16);
    for (var i = 0; i < payload.length; i++) pushBits(bits, payload[i], 8);
    var terminator = Math.min(4, capacity - bits.length);
    pushBits(bits, 0, terminator);
    while (bits.length % 8) bits.push(0);
    var pads = [0xec, 0x11];
    var pi = 0;
    while (bits.length < capacity) pushBits(bits, pads[pi++ % 2], 8);
    var out = [];
    for (var b = 0; b < bits.length; b += 8) {
      var value = 0;
      for (var k = 0; k < 8; k++) value = (value << 1) | bits[b + k];
      out.push(value);
    }
    return out;
  }

  function interleave(data, version) {
    var spec = SPEC[version];
    var blocks = [];
    var offset = 0;
    function take(count, len) {
      for (var i = 0; i < count; i++) {
        var chunk = data.slice(offset, offset + len);
        offset += len;
        blocks.push({ data: chunk, ecc: rsRemainder(chunk, spec.ecc) });
      }
    }
    take(spec.g1[0], spec.g1[1]);
    take(spec.g2[0], spec.g2[1]);
    var maxData = Math.max(spec.g1[1], spec.g2[1] || 0);
    var out = [];
    var i, j;
    for (i = 0; i < maxData; i++) {
      for (j = 0; j < blocks.length; j++) if (i < blocks[j].data.length) out.push(blocks[j].data[i]);
    }
    for (i = 0; i < spec.ecc; i++) {
      for (j = 0; j < blocks.length; j++) out.push(blocks[j].ecc[i]);
    }
    return out;
  }

  function formatBits(mask) {
    var data = mask & 7;
    var rem = data << 10;
    var gen = 0b10100110111;
    for (var i = 14; i >= 10; i--) if ((rem >>> i) & 1) rem ^= gen << (i - 10);
    return ((data << 10) | (rem & 0x3ff)) ^ 0b101010000010010;
  }

  function versionBits(version) {
    var rem = version << 12;
    var gen = 0x1f25;
    for (var i = 17; i >= 12; i--) if ((rem >>> i) & 1) rem ^= gen << (i - 12);
    return ((version << 12) | (rem & 0xfff)) & 0x3ffff;
  }

  function createMatrix(size) {
    var matrix = [];
    var reserved = [];
    for (var y = 0; y < size; y++) {
      matrix.push(new Array(size).fill(0));
      reserved.push(new Array(size).fill(false));
    }
    return { matrix: matrix, reserved: reserved };
  }

  function set(state, x, y, value) {
    if (x < 0 || y < 0 || x >= state.matrix.length || y >= state.matrix.length) return;
    state.matrix[y][x] = value ? 1 : 0;
    state.reserved[y][x] = true;
  }

  function finder(state, x, y) {
    for (var dy = -1; dy <= 7; dy++) {
      for (var dx = -1; dx <= 7; dx++) {
        var xx = x + dx;
        var yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= state.matrix.length || yy >= state.matrix.length) continue;
        var on = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6 && (dx === 0 || dx === 6 || dy === 0 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4));
        set(state, xx, yy, on);
      }
    }
  }

  function alignment(state, cx, cy) {
    for (var dy = -2; dy <= 2; dy++) {
      for (var dx = -2; dx <= 2; dx++) {
        var on = Math.max(Math.abs(dx), Math.abs(dy)) !== 1;
        set(state, cx + dx, cy + dy, on);
      }
    }
  }

  function functionPatterns(state, version) {
    var size = state.matrix.length;
    finder(state, 0, 0);
    finder(state, size - 7, 0);
    finder(state, 0, size - 7);
    for (var i = 0; i < size; i++) {
      if (!state.reserved[i][6]) set(state, 6, i, i % 2 === 0);
      if (!state.reserved[6][i]) set(state, i, 6, i % 2 === 0);
    }
    var centers = ALIGN[version];
    for (var a = 0; a < centers.length; a++) {
      for (var b = 0; b < centers.length; b++) {
        var cx = centers[a];
        var cy = centers[b];
        if ((cx < 9 && cy < 9) || (cx > size - 10 && cy < 9) || (cx < 9 && cy > size - 10)) continue;
        alignment(state, cx, cy);
      }
    }
    set(state, 8, 4 * version + 9, 1);
    reserveFormat(state);
    if (version >= 7) reserveVersion(state);
  }

  function reserveFormat(state) {
    var size = state.matrix.length;
    var topRows = [0, 1, 2, 3, 4, 5, 7, 8];
    var leftCols = [0, 1, 2, 3, 4, 5, 7, 8];
    var i;
    for (i = 0; i < 8; i++) set(state, 8, topRows[i], 0);
    for (i = 0; i < 8; i++) set(state, leftCols[i], 8, 0);
    for (i = 0; i < 8; i++) set(state, size - 1 - i, 8, 0);
    for (i = 0; i < 8; i++) set(state, 8, size - 1 - i, 0);
    set(state, 8, size - 8, 1);
  }

  function reserveVersion(state) {
    var size = state.matrix.length;
    for (var i = 0; i < 18; i++) {
      var row = Math.floor(i / 3);
      var col = size - 11 + (i % 3);
      set(state, col, row, 0);
      set(state, row, col, 0);
    }
  }

  function placeData(state, codewords) {
    var size = state.matrix.length;
    var bits = [];
    for (var i = 0; i < codewords.length; i++) {
      for (var b = 7; b >= 0; b--) bits.push((codewords[i] >> b) & 1);
    }
    var index = 0;
    var upward = true;
    for (var x = size - 1; x > 0; x -= 2) {
      if (x === 6) x = 5;
      for (var step = 0; step < size; step++) {
        var y = upward ? size - 1 - step : step;
        for (var dx = 0; dx < 2; dx++) {
          var xx = x - dx;
          if (state.reserved[y][xx]) continue;
          state.matrix[y][xx] = index < bits.length ? bits[index++] : 0;
        }
      }
      upward = !upward;
    }
  }

  function maskBit(mask, row, col) {
    switch (mask) {
      case 0: return (row + col) % 2 === 0;
      case 1: return row % 2 === 0;
      case 2: return col % 3 === 0;
      case 3: return (row + col) % 3 === 0;
      case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
      case 5: return ((row * col) % 2 + (row * col) % 3) === 0;
      case 6: return (((row * col) % 2 + (row * col) % 3) % 2) === 0;
      default: return (((row + col) % 2 + (row * col) % 3) % 2) === 0;
    }
  }

  function applyMask(state, mask) {
    var size = state.matrix.length;
    var copy = state.matrix.map(function (row) { return row.slice(); });
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        if (!state.reserved[y][x] && maskBit(mask, y, x)) copy[y][x] ^= 1;
      }
    }
    return copy;
  }

  function writeFormat(matrix, mask) {
    var bits = formatBits(mask);
    var size = matrix.length;
    var bit = function (index) { return (bits >>> index) & 1; };
    var topRows = [0, 1, 2, 3, 4, 5, 7, 8];
    var leftCols = [0, 1, 2, 3, 4, 5, 7, 8];
    var i;
    for (i = 0; i < 8; i++) matrix[topRows[i]][8] = bit(i);
    for (i = 0; i < 8; i++) matrix[8][leftCols[i]] = bit(14 - i);
    for (i = 0; i < 8; i++) matrix[8][size - 1 - i] = bit(i);
    for (i = 0; i < 8; i++) matrix[size - 1 - i][8] = bit(14 - i);
    matrix[size - 8][8] = 1;
  }

  function writeVersion(matrix, version) {
    if (version < 7) return;
    var bits = versionBits(version);
    var size = matrix.length;
    for (var i = 0; i < 18; i++) {
      var bit = (bits >>> i) & 1;
      var row = Math.floor(i / 3);
      var col = size - 11 + (i % 3);
      matrix[row][col] = bit;
      matrix[col][row] = bit;
    }
  }

  function penalty(matrix) {
    var size = matrix.length;
    var score = 0;
    var y, x, run, k;
    for (y = 0; y < size; y++) {
      run = 1;
      for (x = 1; x < size; x++) {
        if (matrix[y][x] === matrix[y][x - 1]) run++;
        else { if (run >= 5) score += 3 + (run - 5); run = 1; }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (x = 0; x < size; x++) {
      run = 1;
      for (y = 1; y < size; y++) {
        if (matrix[y][x] === matrix[y - 1][x]) run++;
        else { if (run >= 5) score += 3 + (run - 5); run = 1; }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (y = 0; y < size - 1; y++) {
      for (x = 0; x < size - 1; x++) {
        var v = matrix[y][x];
        if (v === matrix[y][x + 1] && v === matrix[y + 1][x] && v === matrix[y + 1][x + 1]) score += 3;
      }
    }
    var dark = 0;
    for (y = 0; y < size; y++) for (x = 0; x < size; x++) dark += matrix[y][x];
    score += Math.floor(Math.abs(dark * 100 / (size * size) - 50) / 5) * 10;
    return score;
  }

  function prepare(text) {
    var payload = bytesOf(text);
    var version = chooseVersion(payload.length);
    if (!version) throw new Error("QR 內容過長");
    var data = encodeData(payload, version);
    var codewords = interleave(data, version);
    var size = 17 + 4 * version;
    var state = createMatrix(size);
    functionPatterns(state, version);
    placeData(state, codewords);
    return { version: version, size: size, state: state, data: data, codewords: codewords };
  }

  function matrices(text) {
    var prepared = prepare(text);
    var all = [];
    for (var mask = 0; mask < 8; mask++) {
      var matrix = applyMask(prepared.state, mask);
      writeFormat(matrix, mask);
      writeVersion(matrix, prepared.version);
      all.push({ mask: mask, modules: matrix, score: penalty(matrix) });
    }
    return { version: prepared.version, size: prepared.size, data: prepared.data, codewords: prepared.codewords, masks: all };
  }

  function build(text) {
    var packed = matrices(text);
    var best = packed.masks[0];
    for (var i = 1; i < packed.masks.length; i++) if (packed.masks[i].score < best.score) best = packed.masks[i];
    return { version: packed.version, size: packed.size, mask: best.mask, modules: best.modules };
  }

  function toSvg(text, quiet) {
    var qr = build(text);
    var margin = quiet == null ? 4 : quiet;
    var full = qr.size + margin * 2;
    var cells = [];
    for (var y = 0; y < qr.size; y++) {
      for (var x = 0; x < qr.size; x++) {
        if (!qr.modules[y][x]) continue;
        cells.push('<rect x="' + (x + margin) + '" y="' + (y + margin) + '" width="1" height="1"/>');
      }
    }
    return {
      qr: qr,
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + full + " " + full + '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/>' + cells.join("") + "</svg>"
    };
  }

  return {
    build: build,
    matrices: matrices,
    toSvg: toSvg,
    formatBits: formatBits,
    versionBits: versionBits,
    dataCapacity: dataCapacity,
    SPEC: SPEC
  };
});
