/** jsbarcode's DOM-free encoders (we render the bars ourselves with react-native-svg). */
declare module 'jsbarcode/bin/barcodes' {
  type Encoded = { data: string; text?: string } | { data: string; text?: string }[];
  interface Encoder {
    valid(): boolean;
    encode(): Encoded;
  }
  type EncoderCtor = new (data: string, options: Record<string, unknown>) => Encoder;
  const barcodes: {
    CODE128: EncoderCtor;
    EAN13: EncoderCtor;
    [name: string]: EncoderCtor;
  };
  export default barcodes;
}
