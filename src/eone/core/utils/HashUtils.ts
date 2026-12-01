export class HashUtils {
    public static md5(input: string): string {
        const bytes = HashUtils.toUtf8Bytes(input);
        const originalBitLength = bytes.length * 8;

        bytes.push(0x80);
        while (bytes.length % 64 !== 56) {
            bytes.push(0);
        }

        const bitLengthLow = originalBitLength >>> 0;
        const bitLengthHigh = Math.floor(originalBitLength / 0x100000000) >>> 0;
        for (let i = 0; i < 4; i++) {
            bytes.push((bitLengthLow >>> (8 * i)) & 0xff);
        }
        for (let i = 0; i < 4; i++) {
            bytes.push((bitLengthHigh >>> (8 * i)) & 0xff);
        }

        let a = 0x67452301;
        let b = 0xefcdab89;
        let c = 0x98badcfe;
        let d = 0x10325476;

        const shifts = [
            7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
            5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
            4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
            6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
        ];

        const constants: number[] = [];
        for (let i = 0; i < 64; i++) {
            constants[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
        }

        for (let offset = 0; offset < bytes.length; offset += 64) {
            const words: number[] = [];
            for (let i = 0; i < 16; i++) {
                const index = offset + i * 4;
                words[i] = (
                    bytes[index]
                    | (bytes[index + 1] << 8)
                    | (bytes[index + 2] << 16)
                    | (bytes[index + 3] << 24)
                ) >>> 0;
            }

            let aa = a;
            let bb = b;
            let cc = c;
            let dd = d;

            for (let i = 0; i < 64; i++) {
                let f = 0;
                let g = 0;

                if (i < 16) {
                    f = (bb & cc) | (~bb & dd);
                    g = i;
                } else if (i < 32) {
                    f = (dd & bb) | (~dd & cc);
                    g = (5 * i + 1) % 16;
                } else if (i < 48) {
                    f = bb ^ cc ^ dd;
                    g = (3 * i + 5) % 16;
                } else {
                    f = cc ^ (bb | ~dd);
                    g = (7 * i) % 16;
                }

                const temp = dd;
                dd = cc;
                cc = bb;
                bb = (bb + HashUtils.rotateLeft((aa + f + constants[i] + words[g]) >>> 0, shifts[i])) >>> 0;
                aa = temp;
            }

            a = (a + aa) >>> 0;
            b = (b + bb) >>> 0;
            c = (c + cc) >>> 0;
            d = (d + dd) >>> 0;
        }

        return HashUtils.wordToHex(a) + HashUtils.wordToHex(b) + HashUtils.wordToHex(c) + HashUtils.wordToHex(d);
    }

    /**
     * @param excludeKeys 不参与签名的字段（sign 本身总是排除）
     */
    public static signSortedParams(params: Record<string, any>, secretKey: string = "", excludeKeys: string[] = null): string {
        const text = HashUtils.sortedParamText(params, secretKey, excludeKeys);
        return HashUtils.md5(text).toLowerCase();
    }

    public static sortedParamText(params: Record<string, any>, secretKey: string = "", excludeKeys: string[] = null): string {
        const text = Object.keys(params)
            .filter((key) => key !== "sign" && !(excludeKeys && excludeKeys.indexOf(key) >= 0))
            .sort()
            .map((key) => `${key}=${HashUtils.signParamValueToString(params[key])}`)
            .join("&");

        return secretKey ? `${text}&${secretKey}` : text;
    }

    public static signParamValueToString(value: any): string {
        if (value === undefined || value === null) {
            return "";
        }

        if (typeof value === "object") {
            try {
                return JSON.stringify(value);
            } catch (_err) {
                return String(value);
            }
        }

        return String(value);
    }

    public static toUtf8Bytes(input: string): number[] {
        const bytes: number[] = [];
        for (let i = 0; i < input.length; i++) {
            let code = input.charCodeAt(i);

            if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
                const next = input.charCodeAt(i + 1);
                if (next >= 0xdc00 && next <= 0xdfff) {
                    code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
                    i++;
                }
            }

            if (code < 0x80) {
                bytes.push(code);
            } else if (code < 0x800) {
                bytes.push(0xc0 | (code >> 6));
                bytes.push(0x80 | (code & 0x3f));
            } else if (code < 0x10000) {
                bytes.push(0xe0 | (code >> 12));
                bytes.push(0x80 | ((code >> 6) & 0x3f));
                bytes.push(0x80 | (code & 0x3f));
            } else {
                bytes.push(0xf0 | (code >> 18));
                bytes.push(0x80 | ((code >> 12) & 0x3f));
                bytes.push(0x80 | ((code >> 6) & 0x3f));
                bytes.push(0x80 | (code & 0x3f));
            }
        }

        return bytes;
    }

    public static rotateLeft(value: number, shift: number): number {
        return ((value << shift) | (value >>> (32 - shift))) >>> 0;
    }

    public static wordToHex(value: number): string {
        let hex = "";
        for (let i = 0; i < 4; i++) {
            hex += ("0" + ((value >>> (i * 8)) & 0xff).toString(16)).slice(-2);
        }

        return hex;
    }
}
