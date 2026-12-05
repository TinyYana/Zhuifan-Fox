/* 小型 GIF89a 編碼器。256 色固定色盤、LZW。給短片預覽用，不依賴第三方套件。 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.AniPlusGif = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function colorIndex(r, g, b) {
    return ((r >> 5) << 5) | ((g >> 5) << 2) | (b >> 6);
  }

  function lzw(indexes, minCodeSize) {
    var clear = 1 << minCodeSize;
    var eoi = clear + 1;
    var codeSize = minCodeSize + 1;
    var nextCode = eoi + 1;
    var dict = new Map();
    var out = [];
    var bitBuf = 0;
    var bitCount = 0;

    function write(code) {
      bitBuf |= code << bitCount;
      bitCount += codeSize;
      while (bitCount >= 8) {
        out.push(bitBuf & 255);
        bitBuf >>= 8;
        bitCount -= 8;
      }
    }

    function resetDict() {
      dict = new Map();
      codeSize = minCodeSize + 1;
      nextCode = eoi + 1;
    }

    write(clear);
    if (!indexes.length) {
      write(eoi);
      if (bitCount) out.push(bitBuf & 255);
      return out;
    }

    var prefix = String(indexes[0]);
    for (var i = 1; i < indexes.length; i++) {
      var symbol = indexes[i];
      var key = prefix + "," + symbol;
      if (dict.has(key)) {
        prefix = key;
        continue;
      }
      write(prefix.indexOf(",") < 0 ? Number(prefix) : dict.get(prefix));
      if (nextCode < 4096) {
        dict.set(key, nextCode);
        if (nextCode === (1 << codeSize) && codeSize < 12) codeSize += 1;
        nextCode += 1;
      } else {
        write(clear);
        resetDict();
      }
      prefix = String(symbol);
    }
    write(prefix.indexOf(",") < 0 ? Number(prefix) : dict.get(prefix));
    write(eoi);
    if (bitCount) out.push(bitBuf & 255);
    return out;
  }

  function bytes(text) {
    var out = [];
    for (var i = 0; i < text.length; i++) out.push(text.charCodeAt(i) & 255);
    return out;
  }

  function encode(frames, width, height, delayCs) {
    var w = width | 0;
    var h = height | 0;
    var delay = Math.max(2, delayCs | 0);
    var palette = new Uint8Array(256 * 3);
    var r, g, b, index;
    for (index = 0; index < 256; index++) {
      r = (index >> 5) * 36;
      g = ((index >> 2) & 7) * 36;
      b = (index & 3) * 85;
      palette[index * 3] = r > 255 ? 255 : r;
      palette[index * 3 + 1] = g > 255 ? 255 : g;
      palette[index * 3 + 2] = b > 255 ? 255 : b;
    }
    var out = bytes("GIF89a");
    out.push(w & 255, (w >> 8) & 255, h & 255, (h >> 8) & 255, 0xf7, 0, 0);
    for (var p = 0; p < palette.length; p++) out.push(palette[p]);
    out.push(0x21, 0xff, 0x0b);
    bytes("NETSCAPE2.0").forEach(function (n) { out.push(n); });
    out.push(3, 1, 0, 0, 0);

    (frames || []).forEach(function (frame) {
      var indexes = new Uint8Array(w * h);
      var src = frame;
      for (var y = 0; y < h; y++) {
        for (var x = 0; x < w; x++) {
          var i = (y * w + x) * 4;
          indexes[y * w + x] = colorIndex(src[i] || 0, src[i + 1] || 0, src[i + 2] || 0);
        }
      }
      var compressed = lzw(indexes, 8);
      out.push(0x21, 0xf9, 4, 0x08, delay & 255, (delay >> 8) & 255, 0, 0);
      out.push(0x2c, 0, 0, 0, 0, w & 255, (w >> 8) & 255, h & 255, (h >> 8) & 255, 0);
      out.push(8);
      var offset = 0;
      while (offset < compressed.length) {
        var size = Math.min(255, compressed.length - offset);
        out.push(size);
        for (var k = 0; k < size; k++) out.push(compressed[offset + k]);
        offset += size;
      }
      out.push(0);
    });
    out.push(0x3b);
    return new Uint8Array(out);
  }

  return { encode: encode, colorIndex: colorIndex };
});
