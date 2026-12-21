// High-contrast 16px BE monogram, rendered at 3x for the unpacked toolbar.
import {crc32, deflateSync} from "node:zlib";

function chunk(type, data) {
    const length = Buffer.alloc(4), crc = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
}

export function testIcon() {
    const rows = ["11110", "11001", "11001", "11001", "11110", "11001", "11001", "11001", "11110"];
    const pixels = Buffer.alloc(48 * (1 + 48 * 4));
    for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) {
        const col = Math.floor(x / 3), row = Math.floor((y - 10) / 3);
        const b = rows[row]?.[col - 2] === "1";
        const e = row >= 0 && row < 9 && col >= 9 && col < 14 && (col < 11 || row % 4 === 0);
        pixels.writeUInt32BE(b || e ? 0xffffffff : 0x6031caff, y * 193 + 1 + x * 4);
    }
    return Buffer.concat([
        Buffer.from("89504e470d0a1a0a", "hex"),
        chunk("IHDR", Buffer.from("00000030000000300806000000", "hex")),
        chunk("IDAT", deflateSync(pixels)), chunk("IEND", Buffer.alloc(0)),
    ]);
}
