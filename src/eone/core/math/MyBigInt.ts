export class MyBigInt {
    public static MAX_SAFE_INTEGER = 922337203685470000;
    chunks: number[];
    private isNegative: boolean;
    private static readonly CHUNK_SIZE = 14; // 更保守的 9 位（防止乘法溢出）
    private static chunkBase = 10 ** MyBigInt.CHUNK_SIZE;
  
    public static ZERO = new MyBigInt(0);
  
    public static ONE = new MyBigInt(1);
  
    public static Hundred = new MyBigInt(100);

    public static Thousand = new MyBigInt(1000);
  
    public static TenT = new MyBigInt(10000);
  
    public static HundredMillion = new MyBigInt(100000000);

    public static TenMillion = new MyBigInt(10000000);
  
    constructor(value: string | number | { chunks: number[]; isNegative: boolean }) {
      if (typeof value === "object") {
        // 内部构造用
        this.chunks = value.chunks;
        this.isNegative = value.isNegative;
    } else if (typeof value === "number") {
      if (!isFinite(value)) {
        throw new Error(`Invalid number value: ${value} (NaN or Infinity)`);
      }
      if (value > MyBigInt.MAX_SAFE_INTEGER) {
          throw new Error("Number exceeds safe integer range!");
      }
      // if (!Number.isSafeInteger(value)) throw new Error("Number exceeds safe integer range!");

      this.isNegative = value < 0;
      this.chunks = [Math.abs(value)];
      } else {
        this.isNegative = value.startsWith("-");
        const numStr = value.replace(/^-/, "");
        if (!/^\d+$/.test(numStr)) throw new Error("Invalid number string!");
        this.chunks = this.parseStringToChunks(numStr);
      }
      this.normalize(); // 移除前导零
    }
  
    private parseStringToChunks(s: string): number[] {
      const chunks: number[] = [];
      for (let i = s.length; i > 0; i -= MyBigInt.CHUNK_SIZE) {
        const start = Math.max(0, i - MyBigInt.CHUNK_SIZE);
        const chunkStr = s.slice(start, i);
        chunks.push(parseInt(chunkStr, 10));
      }
      return chunks;
    }
  
    private normalize(): MyBigInt {
      // 移除前导零（如 [0, 0, 123] -> [123]）
      while (this.chunks.length > 1 && this.chunks[this.chunks.length - 1] === 0) {
        this.chunks.pop();
      }
      // 处理 "-0" 的情况
      if (this.chunks.length === 1 && this.chunks[0] === 0) {
        this.isNegative = false;
      }
      return this;
    }
  
  public toSafeInt(): number {
    if (this.chunks.length > 1) {
      const valueStr = this.toString();
      throw new Error(`Number exceeds safe integer range! Value: ${valueStr}`);
    }
    return this.isNegative ? -this.chunks[0] : this.chunks[0];
  }
  
    public toString(): string {
      if (this.chunks.length === 0) return "0";
  
      // 最高位不需要补零，其余位需要左补零到 CHUNK_SIZE 长度
      let result = this.chunks[this.chunks.length - 1].toString();
      for (let i = this.chunks.length - 2; i >= 0; i--) {
        let chunkStr = this.chunks[i].toString();
        for (let j = 0; j < MyBigInt.CHUNK_SIZE - chunkStr.length; j++) {
          chunkStr = "0" + chunkStr;
        }
        result += chunkStr;
      }
      return result;
    }
  
    // ---------- 基本运算 ----------
    public add(other: MyBigInt | number): MyBigInt {
      if (other == undefined) {
        other = MyBigInt.ZERO;
      }
      if (typeof other === "number") {
        other = new MyBigInt(other);
      }
      if (this.isNegative !== other.isNegative) {
        // 异号转换为减法：a + (-b) = a - b
        return this.isNegative
          ? other.sub(new MyBigInt({ chunks: this.chunks, isNegative: false }))
          : this.sub(new MyBigInt({ chunks: other.chunks, isNegative: false }));
      }
      const resultChunks: number[] = [];
      let carry = 0;
      const maxLength = Math.max(this.chunks.length, other.chunks.length);
  
      for (let i = 0; i < maxLength || carry > 0; i++) {
        const chunkA = this.chunks[i] || 0;
        const chunkB = other.chunks[i] || 0;
        const sum = chunkA + chunkB + carry;
        resultChunks.push(sum % MyBigInt.chunkBase);
        carry = Math.floor(sum / MyBigInt.chunkBase);
      }
  
      return new MyBigInt({ chunks: resultChunks, isNegative: this.isNegative });
    }
  
    public sub(other: MyBigInt | number): MyBigInt {
      if (typeof other === "number") {
        other = new MyBigInt(other);
      }
      if (this.isNegative !== other.isNegative) {
        // 异号转换为加法：a - (-b) = a + b
        return this.isNegative
          ? new MyBigInt({ chunks: this.chunks, isNegative: true }).add(
            new MyBigInt({ chunks: other.chunks, isNegative: true })
          )
          : this.add(new MyBigInt({ chunks: other.chunks, isNegative: false }));
      }
      const absCompare = this.compareAbs(other);
      if (absCompare === 0) return new MyBigInt("0");
      const isResultNegative = absCompare < 0 ? !this.isNegative : this.isNegative;
      const larger = absCompare > 0 ? this : other;
      const smaller = absCompare > 0 ? other : this;
      const resultChunks: number[] = [];
      let borrow = 0;
      const chunkBase = 10 ** MyBigInt.CHUNK_SIZE;
  
      for (let i = 0; i < larger.chunks.length; i++) {
        const chunkA = larger.chunks[i] || 0;
        const chunkB = smaller.chunks[i] || 0;
        let diff = chunkA - chunkB - borrow;
        borrow = diff < 0 ? 1 : 0;
        if (diff < 0) diff += chunkBase;
        resultChunks.push(diff);
      }
  
      return new MyBigInt({ chunks: resultChunks, isNegative: isResultNegative });
    }
  
    public mul(other: MyBigInt | number): MyBigInt {
      if (typeof other === "number") {
        other = new MyBigInt(other);
      }
      const resultChunks: number[] = Array(this.chunks.length + other.chunks.length).fill(0);
      const chunkBase = 10 ** MyBigInt.CHUNK_SIZE;
      const isResultNegative = this.isNegative !== other.isNegative;
  
      for (let i = 0; i < this.chunks.length; i++) {
        let carry = 0;
        for (let j = 0; j < other.chunks.length || carry > 0; j++) {
          const chunkB = other.chunks[j] || 0;
          const product = this.chunks[i] * chunkB + carry + (resultChunks[i + j] || 0);
          resultChunks[i + j] = product % chunkBase;
          carry = Math.floor(product / chunkBase);
        }
      }
  
      return new MyBigInt({ chunks: resultChunks, isNegative: isResultNegative });
    }
  
    public div(other: MyBigInt | number): MyBigInt {
      return this._div(other).quotient;
    }
  
    public mod(other: MyBigInt | number): MyBigInt {
      return this._div(other).remainder;
    }
  
    public divTenK(): MyBigInt {
      const value = this.toString().substring(0, this.toString().length - 4);
      this.chunks = this.parseStringToChunks(value);
      return this;
    }

    public divTenKFast(): MyBigInt {
      const divisor = 10000;
      const chunkBase = 10 ** MyBigInt.CHUNK_SIZE;
      const chunkBaseQuotient = chunkBase / divisor;
      const resultChunks: number[] = new Array(this.chunks.length);
      let remainder = 0;

      for (let i = this.chunks.length - 1; i >= 0; i--) {
        const chunk = this.chunks[i];
        const quotientChunk = remainder * chunkBaseQuotient + Math.floor(chunk / divisor);
        remainder = chunk % divisor;
        resultChunks[i] = quotientChunk;
      }

      return new MyBigInt({ chunks: resultChunks, isNegative: this.isNegative });
    }

    public scaleByTenK(ratio: number): MyBigInt {
      if (!isFinite(ratio)) {
        throw new Error(`Invalid number value: ${ratio} (NaN or Infinity)`);
      }
      if (ratio === 10000) {
        return this;
      }
      if (ratio === 0 || (this.chunks.length === 1 && this.chunks[0] === 0)) {
        return MyBigInt.ZERO;
      }

      const absRatio = Math.abs(ratio);
      if (Math.floor(absRatio) !== absRatio || absRatio > 900000000) {
        return this.mul(ratio).divTenKFast();
      }

      const limbBase = 10000000;
      const divisor = 10000;
      const productLimbs: number[] = [];
      let carry = 0;

      for (let i = 0; i < this.chunks.length; i++) {
        const chunk = this.chunks[i];
        const low = chunk % limbBase;
        const high = Math.floor(chunk / limbBase);

        let product = low * absRatio + carry;
        productLimbs.push(product % limbBase);
        carry = Math.floor(product / limbBase);

        product = high * absRatio + carry;
        productLimbs.push(product % limbBase);
        carry = Math.floor(product / limbBase);
      }

      while (carry > 0) {
        productLimbs.push(carry % limbBase);
        carry = Math.floor(carry / limbBase);
      }

      const quotientLimbs: number[] = new Array(productLimbs.length);
      let remainder = 0;
      for (let i = productLimbs.length - 1; i >= 0; i--) {
        const value = remainder * limbBase + productLimbs[i];
        quotientLimbs[i] = Math.floor(value / divisor);
        remainder = value % divisor;
      }

      const resultChunks: number[] = [];
      for (let i = 0; i < quotientLimbs.length; i += 2) {
        const low = quotientLimbs[i] || 0;
        const high = quotientLimbs[i + 1] || 0;
        resultChunks.push(low + high * limbBase);
      }

      return new MyBigInt({
        chunks: resultChunks,
        isNegative: this.isNegative !== (ratio < 0)
      });
    }

    public _div(other: MyBigInt | number): { quotient: MyBigInt; remainder: MyBigInt } {
      if (typeof other === "number") {
        other = new MyBigInt(other);
      }
      if (other.chunks.length === 1 && other.chunks[0] === 0) {
        throw new Error("Division by zero!");
      }
      const isResultNegative = this.isNegative !== other.isNegative;
      const dividend = new MyBigInt({ chunks: [...this.chunks], isNegative: false });
      const divisor = new MyBigInt({ chunks: [...other.chunks], isNegative: false });
      let quotient = new MyBigInt("0");
      let current = new MyBigInt("0");
  
      for (let i = dividend.chunks.length - 1; i >= 0; i--) {
        current = new MyBigInt({
          chunks: [dividend.chunks[i], ...current.chunks],
          isNegative: false,
        });
        let q = 0;
        const cmp = current.compareAbs(divisor);
        if (cmp >= 0) {
          let low = 1;
          let high = MyBigInt.chunkBase - 1;
          // 二分法估算商
          while (low <= high) {
            const mid = Math.floor((low + high) / 2);
            const product = divisor.mul(new MyBigInt(mid));
            if (product.compareAbs(current) <= 0) {
              q = mid;
              low = mid + 1;
            } else {
              high = mid - 1;
            }
          }
          const product = divisor.mul(new MyBigInt(q));
          current = current.sub(product);
        }
        quotient = new MyBigInt({
          chunks: [q, ...quotient.chunks],
          isNegative: false,
        });
      }
  
      quotient.isNegative = isResultNegative;
      current.isNegative = this.isNegative; // 余数符号与被除数相同
      return { quotient: quotient.normalize(), remainder: current.normalize() };
    }
  
    public biggerThanZero(): boolean {
      return this.compare(MyBigInt.ZERO) > 0;
    }
  
    public biggerThan(other: MyBigInt): boolean {
      return this.compare(other) > 0;
    }

    public smallerThan(other: MyBigInt): boolean {
      return this.compare(other) < 0;
    }

    public equals(other: MyBigInt) : boolean {
      return this.compare(other) === 0;
    }
  
    public biggerEqual(other: MyBigInt): boolean {
      return this.compare(other) >= 0;
    }
  
    public static getBigger(a: MyBigInt, b: MyBigInt): MyBigInt {
      return a.compare(b) > 0 ? a : b;
    }
  
    public static isBigger(a: MyBigInt | number, b: MyBigInt | number): boolean {
      if (typeof a === "number") a = new MyBigInt(a);
      if (typeof b === "number") b = new MyBigInt(b);
      return MyBigInt.getBigger(a, b).compare(b) >= 0;
    }

    /**
     * 求 a/b的百分比，结果保留2位小数
     * 注意：他们的结果必须在有效的float范围
     * 
     * @param a 分子
     * @param b 分母
     * @returns 
     */
    public static percent(a: MyBigInt, b: MyBigInt): number {
      const strPercent = BigIntUtils.percentageOf(a, b, 2);
      return parseFloat(strPercent);
    }

    public percent(other: MyBigInt): number {
      return MyBigInt.percent(this, other);
    }

    /**
     * 浮点数除法，返回的是string
     * 
     * @param other 除数
     * @param decimalPlaces 小数位
     * @returns 
     */
    public divFloat(other : MyBigInt, decimalPlaces:number = 2) : string {
      return BigIntUtils.percentageOf(this, other, decimalPlaces);
    }
  
    private compare(other: MyBigInt): number {
      if (this.isNegative === other.isNegative) {
        if (this.isNegative) {
          return -this.compareAbs(other);
        }
        return this.compareAbs(other);
      } else {
        return this.isNegative ? -1 : 1;
      }
    }
  
    private compareAbs(other: MyBigInt): number {
      if (this.chunks.length !== other.chunks.length) {
        return this.chunks.length - other.chunks.length;
      }
      for (let i = this.chunks.length - 1; i >= 0; i--) {
        if (this.chunks[i] !== other.chunks[i]) {
          return this.chunks[i] - other.chunks[i];
        }
      }
      return 0;
    }
  
    public get negative(): boolean {
      return this.isNegative;
    }
    public set negative(value: boolean) {
      this.isNegative = value;
    }
  }
  
  class BigIntUtils {
    /**
     * 计算 this 占 other 的百分比
     * @param other 分母
     * @param decimalPlaces 小数位数（默认2位）
     * @returns 百分比字符串，如 "25.50%"
     */
    public static percentageOf(self: MyBigInt, other: MyBigInt, decimalPlaces: number = 10): string {
      if (other.chunks.length === 1 && other.chunks[0] === 0) {
        throw new Error("Cannot calculate percentage with zero denominator!");
      }
  
      // 计算 (this / other) * 100
      const numerator = self;
      const divisionResult = numerator._div(other);
  
      // 处理整数部分和小数部分
      return this.formatPercentage(divisionResult.quotient, divisionResult.remainder, other, decimalPlaces);
    }
  
    public static formatPercentage(
      quotient: MyBigInt,
      remainder: MyBigInt,
      divisor: MyBigInt,
      decimalPlaces: number
    ): string {
      const integerPart = quotient.toString();
  
      if (decimalPlaces === 0) {
        return `${integerPart}`;
      }
  
      // 计算小数部分： (remainder * 10^decimalPlaces * 10) / divisor
      const scaleFactor = new MyBigInt("1" + "0".repeat(decimalPlaces + 1));
      const scaledRemainder = remainder.mul(scaleFactor);
      const decimalDivision = scaledRemainder._div(divisor);
  
            // 取前 decimalPlaces 位，注意四舍五入
      let decimalStr = decimalDivision.quotient.toString();

      // 确保小数部分有足够的位数，不足的前面补0
      while (decimalStr.length < decimalPlaces + 1) {
        decimalStr = "0" + decimalStr;
      }

      // 处理四舍五入
      const roundingDigit = parseInt(decimalStr[decimalPlaces] || "0");
      decimalStr = decimalStr.substring(0, decimalPlaces);

      if (roundingDigit >= 5) {
        // 需要进位
        const decimalValue = new MyBigInt(decimalStr || "0");
        const incremented = decimalValue.add(MyBigInt.ONE);
        let incrementedStr = incremented.toString();
        
        // 确保进位后的小数部分有足够的位数
        while (incrementedStr.length < decimalPlaces) {
          incrementedStr = "0" + incrementedStr;
        }

        // 如果小数部分进位导致整数部分变化
        if (incrementedStr.length > decimalPlaces) {
          const integerValue = new MyBigInt(integerPart);
          const newInteger = integerValue.add(MyBigInt.ONE);
          return `${newInteger.toString()}.${"0".repeat(decimalPlaces)}`;
        }
        decimalStr = incrementedStr;
      }

      // 确保最终的小数部分有足够的位数
      while (decimalStr.length < decimalPlaces) {
        decimalStr = "0" + decimalStr;
      }

      return `${integerPart}.${decimalStr}`;
    }
}
