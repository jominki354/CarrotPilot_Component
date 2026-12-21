export function qrcode(version: number, level: 'L'): {
  addData(data: string, mode: 'Alphanumeric'): void;
  make(): void;
  getModuleCount(): number;
  isDark(row: number, column: number): boolean;
};
