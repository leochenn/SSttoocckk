import { describe, it, expect, vi } from 'vitest';
import { StockService } from '../modules/stock.js';

describe('StockService', () => {
    describe('getPrefixedCode', () => {
        it('should return sh prefix for 000001 (special index)', () => {
            expect(StockService.getPrefixedCode('000001')).toBe('sh000001');
        });

        it('should return sh prefix for codes starting with 6', () => {
            expect(StockService.getPrefixedCode('600036')).toBe('sh600036');
        });

        it('should recognize Shanghai convertible bond ranges', () => {
            expect(StockService.getPrefixedCode('110081')).toBe('sh110081');
            expect(StockService.getPrefixedCode('111000')).toBe('sh111000');
            expect(StockService.getPrefixedCode('113589')).toBe('sh113589');
            expect(StockService.getPrefixedCode('118038')).toBe('sh118038');
        });

        it('should recognize Shenzhen convertible bond ranges', () => {
            expect(StockService.getPrefixedCode('123183')).toBe('sz123183');
            expect(StockService.getPrefixedCode('127049')).toBe('sz127049');
            expect(StockService.getPrefixedCode('128138')).toBe('sz128138');
        });

        it('should recognize Beijing market codes', () => {
            expect(StockService.getPrefixedCode('920001')).toBe('bj920001');
        });

        it('should return sz prefix for other codes', () => {
            expect(StockService.getPrefixedCode('000651')).toBe('sz000651');
        });
    });

    describe('fetchStockData', () => {
        it('should fetch and parse stock data correctly', async () => {
            const mockResponse = `v_sz000001="1~平安银行~000001~10.50~10.40~10.45~45678~34567~45678~10.50~15~10.30~10.00~10.80~3000~4000~5000~6000~7000~8000~9000~2000~1000~0000~500~2.5~4.5~6.7~1.2~2.3~20231027153000~0.10~0.96~10.55~10.33~...";`;
            
            // Mock TextDecoder to handle utf-8 even when 'gbk' is requested in test
            const OriginalTextDecoder = global.TextDecoder;
            global.TextDecoder = class extends OriginalTextDecoder {
                constructor(encoding) {
                    super('utf-8'); // Force utf-8 for mock data
                }
            };

            global.fetch = vi.fn().mockResolvedValue({
                blob: async () => ({
                    arrayBuffer: async () => new TextEncoder().encode(mockResponse)
                })
            });

            const data = await StockService.fetchStockData([{ code: '000001', market: 'SZ' }]);
            
            expect(global.fetch).toHaveBeenCalledWith('https://qt.gtimg.cn/q=sz000001');
            expect(data['000001']).toBeDefined();
            expect(data['SZ000001']).toBeDefined();
            expect(data['000001'].name).toBe('平安银行');
            expect(data['000001'].currentPrice).toBe(10.50);
            expect(data['000001'].change).toBe(0.10);
            expect(data['000001'].changePercent).toBe(0.96);
        });

        it('should handle empty input', async () => {
            const data = await StockService.fetchStockData([]);
            expect(data).toEqual({});
        });

        it('should return both valid candidates for an ambiguous numeric code', async () => {
            const quote = (prefix, name) => `v_${prefix}000852="1~${name}~000852~10.50~10.40~10.45~45678~34567~45678~10.50~15~10.30~10.00~10.80~3000~4000~5000~6000~7000~8000~9000~2000~1000~0000~500~2.5~4.5~6.7~1.2~2.3~20231027153000~0.10~0.96~10.55~10.33~...";`;
            const mockResponse = `${quote('sz', '石化机械')}\n${quote('sh', '中证1000')}`;
            const OriginalTextDecoder = global.TextDecoder;
            global.TextDecoder = class extends OriginalTextDecoder {
                constructor() {
                    super('utf-8');
                }
            };
            global.fetch = vi.fn().mockResolvedValue({
                blob: async () => ({
                    arrayBuffer: async () => new TextEncoder().encode(mockResponse)
                })
            });

            const result = await StockService.resolveSecurity('000852');

            expect(global.fetch).toHaveBeenCalledWith('https://qt.gtimg.cn/q=sz000852,sh000852');
            expect(result.status).toBe('ambiguous');
            expect(result.candidates.map(item => item.symbol)).toEqual(['SZ000852', 'SH000852']);
        });
    });
});
