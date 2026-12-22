declare module 'virtual:audio' {
  /** キー → [ファイル, バイト数, 秒, 必要になる日, 発音が不確かなら1] */
  export const audioIndex: Record<string, [file: string, bytes: number, duration: number, day: number, doubtful: 0 | 1]>;
  /** この版で学べる日数（通常は45、先行版は音声が揃った連続日数）。 */
  export const availableDays: number;
  export const audioSources: { lang: string; name: string; version: string; license: string; licenseUrl: string; attribution: string; url: string }[];
}
declare module '*.css';
declare module '@fontsource/noto-sans-khmer/*';
