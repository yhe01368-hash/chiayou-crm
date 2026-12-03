import { useParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { shipmentApi } from '../services/api';
import { ArrowLeft, Printer, Download } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { format } from 'date-fns';
import { zhTW } from 'date-fns/locale';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';

/* ============================================================
   紙張規格（點陣印表機 Epson LQ-310 專用）
   ------------------------------------------------------------
   「中一刀」= Letter 8.5" × 11" 對半切 → 寬 8.5" × 高 5.5"（橫式）
   桌面的「嘉祐進銷存」出貨單列印也是用這個尺寸（QPainter 畫向量文字），
   在 LQ-310 上實測正常，所以驅動程式的紙寬就是 8.5in。

   ★ 若你的驅動程式設的是別的尺寸，只改下面這兩個數字即可，
     全部版面（@page / 截圖 / PDF）都會跟著算。
   ============================================================ */
const PAPER_W_IN = 8.5;   // 紙寬（吋）
const PAPER_H_IN = 5.5;   // 紙高（吋）
const PAPER_W_PT = PAPER_W_IN * 72;   // 612 pt
const PAPER_H_PT = PAPER_H_IN * 72;   // 396 pt

/**
 * 安全邊距（吋）。點陣印表機有「非可列印區」（約 0.17～0.25 吋），
 * 內容太靠邊會被切掉。0.4 吋左右可留白，桌面的「嘉祐進銷存」用 0.5 吋。
 */
const INSET_H_IN = 0.4;
const INSET_V_IN = 0.3;

/**
 * 影像解析度倍率。
 * html2canvas 的 scale=1 只有 96 DPI，印到 LQ-310（180/360 DPI）會被放大 → 糊。
 * LQ-310 圖形最高 360 DPI，取 scale=3 = 288 DPI（>=180 DPI 才不會糊）。
 */
const RENDER_SCALE = 3;

/**
 * 字級（pt）。
 * ★ 點陣印表機（24 針）有「固定點陣字格」，字級越小筆畫擠越近。
 *   10pt 以下時橫筆會互相沾到，看起來糊。
 *   → 所以最小字級訂為 10pt（Epson 建議值）。
 */
const FS_BODY    = '10pt';    // 表格內文 / 客戶資料 / 注意事項
const FS_SMALL   = '10pt';    // 簽收欄 / 表頭（仍用 10pt，不用 9pt）
const FS_TITLE   = '14.7pt';  // 「出 貨 單」標題
const FS_COMPANY = '11.5pt';  // 公司名稱
const FS_ADDR    = '10pt';    // 地址 / 電話 / 貨單號碼

/**
 * ★ 字型選擇（2026-12-03 實測重訂）
 *
 * 實測方法：真實 Windows Chrome → PDF → 180 DPI 點陣化，量「連通元件數」。
 *   元件數 > 360 DPI 的元件數 = 該字的筆畫斷裂成兩截（草稿模式會印不出來）。
 *
 * 10pt / 180 DPI 實測結果（越高 = 斷筆越嚴重）：
 *   Microsoft JhengHei Bold   -31  ← 最安全（筆畫在 180 DPI 反而比 360 DPI 還完整）
 *   Microsoft YaHei           -23
 *   Microsoft JhengHei        -11  ← 推薦
 *   DFKai-SB (標楷體) 12pt    -9
 *   SimSun (新細明體)         +42
 *   MingLiU (細明體) 10pt   +75~76  ← 斷筆最嚴重
 *
 * ⚠ 舊版把「細明體」放第一順位是錯的 —— 細明體是襯線體，橫筆細，
 *   在 180 DPI 下幾乎每個字都斷（實測 95 個字裡 82 個斷）。
 *   Epson 說的「內建 ROM 字型」是指印表機自己 ROM 裡的點陣字，
 *   瀏覽器列印時並不會自動改用 ROM 字型，而是把螢幕上的向量字交給驅動程式重新點陣化，
 *   所以「用 ROM 字型」這招在瀏覽器路線行不通。
 *   → 唯一有效的是：選「筆畫粗壯、即使點陣化也不會斷」的字型。
 *
 * 微軟正黑體（Microsoft JhengHei）是黑體，筆畫粗細平均，點陣化後最完整。
 */
const FONT_STACK =
  '"Microsoft JhengHei", "微軟正黑體", "Microsoft JhengHei UI", ' +
  '"Microsoft YaHei", "微軟雅黑", "MingLiU", "細明體", sans-serif';

export default function ShipmentPrint() {
  const { id } = useParams();
  const paperRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);
  const [showTax, setShowTax] = useState(true);
  const [showDialog, setShowDialog] = useState(false);
  // 'print' = 走瀏覽器列印（向量文字，最清晰）；'pdf' = 下載 PDF（288 DPI 點陣圖）
  const [action, setAction] = useState<'print' | 'pdf'>('print');
  // 上下留白（px），由 computeVInset() 動態計算，讓上下留白對稱且不溢出
  const [padV, setPadV] = useState(INSET_V_IN * 96);

  const { data: shipment, isLoading } = useQuery({
    queryKey: ['shipment', id],
    queryFn: () => shipmentApi.getById(id!).then(res => res.data),
  });

  useEffect(() => {
    if (shipment && shipment.tax_included !== undefined) {
      setShowTax(shipment.tax_included);
    }
  }, [shipment]);

  useEffect(() => {
    // 不要在頁面載入時自動列印，等待使用者選擇
  }, []);

  const handleDownloadPDF = async () => {
    if (!paperRef.current) return;
    setDownloading(true);
    try {
      const PAPER_W_PX = Math.round(PAPER_W_IN * 96);   // 816
      const PAPER_H_PX = Math.round(PAPER_H_IN * 96);   // 528
      const canvas = await html2canvas(paperRef.current, {
        // ★ scale 必須 >= 2，否則只有 96 DPI，點陣機放大後會糊掉
        scale: RENDER_SCALE,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        // ★ 截取範圍 = 整張紙（邏輯 px），html2canvas 會再乘 scale
        //   816 × 528 × 3 = 2448 × 1584 = 288 DPI
        width: PAPER_W_PX,
        height: PAPER_H_PX,
        windowWidth: PAPER_W_PX,
        windowHeight: PAPER_H_PX,
        // ★ 關鍵：在複製出來的 DOM 上，把紙張強制成「正好 8.5in × 5.5in」
        //   這樣截出來的圖就是正確比例（2448×1584 = 288 DPI），
        //   塞進 612×396pt 的 PDF 才不會變形、不會裁切。
        onclone: (doc) => {
          const el = doc.querySelector('.shipment-paper') as HTMLElement | null;
          if (el) {
            // ★ 截「整張紙」：外框 = 8.5in × 5.5in，安全邊距用 padding 內嵌。
            //   這樣截出來的圖跟 PDF 頁面是 1:1，不會被拉伸、不會裁切，
            //   而且內容自動避開點陣機的非可列印區。
            //
            //   ⚠ 必須用 setProperty(..., 'important')：
            //   @media screen 裡有 .shipment-paper { width: 100% !important;
            //     min-height: calc(100vh - 150px) !important; }
            //   stylesheet 的 !important 會贏過 inline style（非 important），
            //   導致截出來的寬度不是 8.5in。
            const set = (k: string, v: string) => el.style.setProperty(k, v, 'important');
            set('width', `${PAPER_W_IN}in`);
            set('max-width', `${PAPER_W_IN}in`);
            set('min-width', `${PAPER_W_IN}in`);
            set('height', `${PAPER_H_IN}in`);
            set('min-height', `${PAPER_H_IN}in`);
            set('max-height', `${PAPER_H_IN}in`);
            set('box-sizing', 'border-box');
            set('padding', '0');
            set('margin', '0');
            set('border-radius', '0');
            set('box-shadow', 'none');
            // ★ 上下留白對稱（動態計算，不會溢出）
            //   做法：先量內容實際高度，再把剩餘空間平均分給上下 padding。
            //   內容太高時上下各給最小值 INSET_V_IN，寧可讓瀏覽器縮放也不要被裁切。
            const probe = el.cloneNode(true) as HTMLElement;
            probe.style.setProperty('position', 'absolute', 'important');
            probe.style.setProperty('visibility', 'hidden', 'important');
            probe.style.setProperty('height', 'auto', 'important');
            probe.style.setProperty('min-height', '0', 'important');
            probe.style.setProperty('max-height', 'none', 'important');
            probe.style.setProperty('padding', '0', 'important');
            probe.style.setProperty('width', `${PAPER_W_IN}in`, 'important');
            el.parentElement?.appendChild(probe);
            const contentH = probe.getBoundingClientRect().height;
            probe.remove();
            const paperH = PAPER_H_IN * 96;
            const minPad = INSET_V_IN * 96;
            const free = paperH - contentH;
            const padV = free > 0 ? Math.max(minPad, free / 2) : minPad;
            set('padding', `${padV}px ${INSET_H_IN * 96}px`);
            // 若內容仍然太高（padV 已是最小值），讓內容等比縮小而不是被裁切
            if (contentH + padV * 2 > paperH) {
              const scale = (paperH - minPad * 2) / contentH;
              set('transform', `scale(${scale.toFixed(4)})`);
              set('transform-origin', 'top left');
              set('height', `${(contentH * scale)}px`, 'important');
            }
          }
          // ★ html2canvas 不會套用 @font-face / 合成粗體的處理有時跟瀏覽器不同，
          //   在 clone 上明確指定字型堆疊，確保跟螢幕預覽一致。
          //   （正黑體在 Windows 有真實粗體檔 msjhbd.ttc，不會退化成合成粗體）
          const paper = doc.querySelector('.shipment-paper') as HTMLElement | null;
          if (paper) {
            paper.style.setProperty('font-family', FONT_STACK, 'important');
          }
          doc.querySelectorAll('.no-print').forEach(n => n.remove());
        },
      });
      const imgData = canvas.toDataURL('image/png');
      // jsPDF 的 portrait 會把 format 寬高互換（已知 bug），
      // 所以一律用 landscape + format:[寬,高]，MediaBox 才會是 612×396。
      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'pt',
        format: [PAPER_W_PT, PAPER_H_PT],
      });
      // 圖片鋪滿整頁，不留白、不裁切、不變形
      pdf.addImage(imgData, 'PNG', 0, 0, PAPER_W_PT, PAPER_H_PT);
      pdf.save('出貨單_' + (shipment?.shipment_number || id) + '.pdf');
    } catch (err) {
      console.error('PDF generation failed:', err);
    } finally {
      setDownloading(false);
    }
  };

  const handlePrint = () => {
    // ★ 紙張尺寸必須跟驅動程式一致，否則瀏覽器會縮放整頁 → 文字糊掉
    //   8.5in × 5.5in 橫式（Letter 對半切）
    //
    // ★ @page 尺寸放在 React 自己的 <style> 裡（一直存在），
    //   上下 margin 用 state padV 動態帶入。
    //   不要另外 append 一個 style element ——
    //   append 的 element 位置在 head 較前面，會被 React 的規則
    //   (!important) 蓋掉，結果上下 margin 不生效。
    setTimeout(() => window.print(), 60);
  };

  /**
   * 計算上下留白（px），讓上下對稱且不溢出。
   * 內容高度 = 所有子元素（含 margin）的高度和。
   * 紙高 528px，內容約 448px → 剩 80px 平均分配 → 上下各 40px。
   */
  const computeVInset = (): number => {
    const el = paperRef.current;
    if (!el) return INSET_V_IN * 96;
    const paperH = PAPER_H_IN * 96;
    const probe = el.cloneNode(true) as HTMLElement;
    probe.style.setProperty('position', 'absolute', 'important');
    probe.style.setProperty('visibility', 'hidden', 'important');
    probe.style.setProperty('height', 'auto', 'important');
    probe.style.setProperty('min-height', '0', 'important');
    probe.style.setProperty('max-height', 'none', 'important');
    probe.style.setProperty('padding', '0', 'important');
    probe.style.setProperty('margin', '0', 'important');
    probe.style.setProperty('width', `${PAPER_W_IN - INSET_H_IN * 2}in`, 'important');
    el.parentElement?.appendChild(probe);
    const contentH = probe.getBoundingClientRect().height;
    probe.remove();
    const minPad = INSET_V_IN * 96;
    const free = paperH - contentH;
    return free > 0 ? Math.max(minPad, free / 2) : minPad;
  };

  const runAction = (tax: boolean) => {
    setShowTax(tax);
    const act = action;
    setShowDialog(false);
    // 先算好上下留白（需要在稅額列切換後的最終版面上量）
    setPadV(computeVInset());
    // 等 React 重繪完成（稅額列會改變版面高度）再動作
    setTimeout(() => {
      if (act === 'pdf') handleDownloadPDF();
      else handlePrint();
    }, 250);
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-gray-50">
        <div className="text-gray-500">載入中...</div>
      </div>
    );
  }

  if (!shipment) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-gray-50">
        <div className="text-gray-500 mb-4">找不到出貨單</div>
        <Link to="/shipments" className="btn btn-secondary">返回列表</Link>
      </div>
    );
  }

  const formatRocDate = (dateStr: string) => {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    const rocYear = d.getFullYear() - 1911;
    return rocYear + ' 年 ' + format(d, 'MM 月 dd 日', { locale: zhTW });
  };

  const formatCurrency = (amount: number) => '$' + Number(amount).toLocaleString();
  const items = shipment.items || [];
  const totalAmount = items.reduce((sum: number, item: any) => sum + Number(item.subtotal || 0), 0);
  const taxAmount = Math.round(totalAmount * 0.05);

  const border = '1px solid #1a1a1a';

  return (
    <>
      <style>{`
        @page {
          size: ${PAPER_W_IN}in ${PAPER_H_IN}in landscape;
          margin: 0;
        }
        
        @media screen {
          .shipment-paper {
            width: 100% !important;
            max-width: 900px !important;
            min-height: calc(100vh - 150px) !important;
            box-shadow: 0 4px 20px rgba(0,0,0,0.15) !important;
            border-radius: 8px !important;
            margin: 0 auto !important;
            font-size: 14px !important;
            padding: 20px !important;
          }
          .no-print {
            position: sticky;
            top: 0;
            z-index: 100;
            background: white;
            padding: 1rem;
          }
        }
        
        @media print {
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            width: 100% !important;
            height: auto !important;
            background: #fff !important;
            overflow: visible !important;
          }
          /* ★ 清掉所有祖先層的 Tailwind padding/margin。
             否則 <main class="p-4 lg:p-6"> 的 24px + 外層 16px
             會全部變成「上方空白」，把內容往下推 → 下方框線被切掉。 */
          body > div,
          body > div > div,
          body > div > div > div,
          body > div > div > div > main,
          main > div {
            margin: 0 !important;
            padding: 0 !important;
            width: auto !important;
            min-height: 0 !important;
            max-height: none !important;
            height: auto !important;
            background: #fff !important;
            overflow: visible !important;
            /* ★ 外層是 flex + items-center，會把單據水平置中 → 左右留白不對稱。
                 改成靠左上角，邊距完全由 .shipment-paper 的 margin 控制。 */
            display: block !important;
            justify-content: flex-start !important;
            align-items: flex-start !important;
          }
          .no-print {
            display: none !important;
          }
          .shipment-paper {
            /* ★ 列印路線：寬度 = 紙寬 - 左右安全邊距，避開點陣機非可列印區
                 8.5in 紙 → 內容寬 7.7in，左上角對齊，不要 margin auto
               ★ margin-bottom 一定要留！舊版寫 0 導致：
                 內容 448px + 上邊距 28.8px = 477px，剩 51px 給下邊距
                 若下邊距為 0 會讓下框線貼到紙緣甚至被裁切。
               ★ 上下 margin 用動態計算值 padV → 上下留白對稱且不溢出。 */
            width: ${PAPER_W_IN - INSET_H_IN * 2}in !important;
            max-width: ${PAPER_W_IN - INSET_H_IN * 2}in !important;
            transform: scale(1) !important;
            transform-origin: top left !important;
            font-size: ${FS_BODY} !important;
            padding: 2pt !important;
            margin: ${padV}px ${INSET_H_IN * 96}px ${padV}px ${INSET_H_IN * 96}px !important;
            overflow: visible !important;
          }
          * {
            box-sizing: border-box !important;
          }
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
      `}</style>

      <div className="min-h-screen bg-gray-100 print:bg-white flex flex-col items-center pt-4">
        <div className="no-print flex gap-2 mb-4 sticky top-0 z-50 bg-white p-2 shadow-md">
          <Link to="/shipments" className="btn btn-secondary flex items-center gap-2">
            <ArrowLeft size={16} /> 返回列表
          </Link>
          <button onClick={() => { setAction('print'); setShowDialog(true); }} className="btn btn-primary flex items-center gap-2">
            <Printer size={16} /> 列印
          </button>
          <button onClick={() => { setAction('pdf'); setShowDialog(true); }} className="btn btn-secondary flex items-center gap-2" disabled={downloading}>
            <Download size={16} /> {downloading ? '產生中...' : '下載PDF'}
          </button>
        </div>

        {/* 稅額選擇對話框 */}
        {showDialog && (
          <div className="no-print" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div className="bg-white rounded-lg p-6 shadow-xl max-w-sm w-full mx-4" style={{ position: 'relative', zIndex: 10000 }}>
              <h3 className="text-lg font-bold mb-4">
                {action === 'pdf' ? '選擇下載選項' : '選擇列印選項'}
              </h3>
              <p className="text-gray-600 mb-4">是否要包含稅額與總計？</p>
              <div className="flex gap-3">
                <button
                  onClick={() => runAction(true)}
                  className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
                >
                  是（含稅額）
                </button>
                <button
                  onClick={() => runAction(false)}
                  className="flex-1 px-4 py-2 bg-gray-200 text-gray-800 rounded-lg hover:bg-gray-300"
                >
                  否（不含金稅）
                </button>
              </div>
              <button
                onClick={() => setShowDialog(false)}
                className="mt-3 w-full text-center text-gray-500 hover:text-gray-700"
              >
                取消
              </button>
            </div>
          </div>
        )}

        <div ref={paperRef} className="shipment-paper" style={{
          width: `${PAPER_W_IN}in`,
          backgroundColor: '#fff',
          padding: '2pt',
          boxSizing: 'border-box',
          // ★ 微軟正黑體（Microsoft JhengHei）：黑體筆畫粗細平均，
          //   實測在 180 DPI 點陣化後筆畫最完整（不會斷筆）。
          //   ⚠ 不要用「細明體」：襯線體橫筆細，180 DPI 下幾乎每個字都斷筆。
          fontFamily: FONT_STACK,
          fontSize: FS_BODY,
          fontWeight: 'bold',
          color: '#1a1a1a',
          lineHeight: 1.3,
        }}>
          {/* 公司抬頭列 */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '3pt' }}>
            <div>
              <div style={{ fontSize: FS_COMPANY, fontWeight: 'bold', color: '#1a1a1a' }}>嘉祐資訊企業有限公司</div>
              <div style={{ fontSize: FS_ADDR, fontWeight: 'bold', color: '#444', lineHeight: 1.2 }}>台中市豐原區中正路 737 巷 23 弄 2 號</div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2pt', fontSize: FS_ADDR, fontWeight: 'bold' }}>
              <div>電話：04-25279968 傳真：04-25279997</div>
              <div style={{ background: '#e0e0e0', color: '#1a1a1a', padding: '2pt 4pt', fontSize: FS_ADDR, fontWeight: 'bold' }}>
                貨單號碼：{shipment.shipment_number}
              </div>
            </div>
          </div>

          {/* 頁面大標題 */}
          <div style={{ textAlign: 'center', fontSize: FS_TITLE, fontWeight: 'bold', letterSpacing: '4pt', border: '1.5px solid #1a1a1a', padding: '3pt 0', marginBottom: '3pt' }}>
            出 貨 單
          </div>

          {/* 客戶資料區 - 兩列 */}
          <div style={{ border, padding: '3pt', marginBottom: '3pt' }}>
            {/* 第一列：客戶名稱 + 客戶地址 */}
            <div style={{ display: 'flex', gap: '2pt', fontSize: '10pt', fontWeight: 'bold', lineHeight: 1.6, alignItems: 'center', justifyContent: 'space-between', marginBottom: '2pt' }}>
              <span style={{ whiteSpace: 'nowrap' }}>客戶名稱：</span>
              <span style={{ flex: 1 }}>{shipment.customer?.name || '-'}</span>
              <span style={{ whiteSpace: 'nowrap' }}>客戶地址：</span>
              <span style={{ flex: 2 }}>{shipment.customer?.address || '-'}</span>
            </div>
            {/* 第二列：電話、傳真、手機、統編、聯絡人 */}
            <div style={{ display: 'flex', gap: '2pt', fontSize: '10pt', fontWeight: 'bold', lineHeight: 1.6, alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ whiteSpace: 'nowrap' }}>電 話：</span>
              <span style={{ flex: 1 }}>{shipment.customer?.phone || '-'}</span>
              <span style={{ whiteSpace: 'nowrap' }}>傳 真：</span>
              <span style={{ flex: 1 }}>{shipment.customer?.fax || '-'}</span>
              <span style={{ whiteSpace: 'nowrap' }}>手 機：</span>
              <span style={{ flex: 1 }}>{shipment.customer?.phone2 || '-'}</span>
              <span style={{ whiteSpace: 'nowrap' }}>統 編：</span>
              <span style={{ flex: 1 }}>{shipment.customer?.tax_id || '-'}</span>
              <span style={{ whiteSpace: 'nowrap' }}>聯絡人：</span>
              <span style={{ flex: 1 }}>{shipment.customer?.contact || '-'}</span>
            </div>
          </div>

          {/* 商品明細 */}
          <div style={{ marginBottom: '3pt' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: FS_BODY }}>
              <thead>
                <tr>
                  <th style={{ ...th, width: '45%' }}>項目名稱</th>
                  <th style={{ ...th, width: '10%', textAlign: 'center' }}>數量</th>
                  <th style={{ ...th, width: '8%', textAlign: 'center' }}>單位</th>
                  <th style={{ ...th, width: '18%', textAlign: 'right' }}>單價</th>
                  <th style={{ ...th, width: '19%', textAlign: 'right' }}>金額</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i}>
                      <td style={td}></td>
                      <td style={{ ...td, textAlign: 'center' }}></td>
                      <td style={{ ...td, textAlign: 'center' }}></td>
                      <td style={{ ...td, textAlign: 'right' }}></td>
                      <td style={{ ...td, textAlign: 'right' }}></td>
                    </tr>
                  ))
                ) : (
                  items.map((item: any, idx: number) => (
                    <tr key={item.id || idx}>
                      <td style={td}>{item.product_name || item.product_id}</td>
                      <td style={{ ...td, textAlign: 'center' }}>{item.quantity}</td>
                      <td style={{ ...td, textAlign: 'center' }}>組</td>
                      <td style={{ ...td, textAlign: 'right' }}>{formatCurrency(item.unit_price)}</td>
                      <td style={{ ...td, textAlign: 'right' }}>{formatCurrency(item.subtotal)}</td>
                    </tr>
                  ))
                )}
                {items.length < 5 && Array.from({ length: Math.max(0, 5 - items.length) }).map((_, i) => (
                  <tr key={'e' + i}>
                    <td style={{ ...td, height: '14pt' }}></td>
                    <td style={{ ...td, height: '14pt', textAlign: 'center' }}></td>
                    <td style={{ ...td, height: '14pt', textAlign: 'center' }}></td>
                    <td style={{ ...td, height: '14pt', textAlign: 'right' }}></td>
                    <td style={{ ...td, height: '14pt', textAlign: 'right' }}></td>
                  </tr>
                ))}
                {/* 稅額與總計 */}
                {showTax && (
                  <>
                    <tr>
                      <td colSpan={3} style={{ ...td, textAlign: 'right', fontWeight: 'bold', paddingRight: '4pt' }}>稅額：</td>
                      <td style={td}></td>
                      <td style={{ ...td, textAlign: 'right', fontWeight: 'bold' }}>{formatCurrency(taxAmount)}</td>
                    </tr>
                    <tr>
                      <td colSpan={3} style={{ ...td, textAlign: 'right', fontWeight: 'bold', paddingRight: '4pt' }}>總計：</td>
                      <td style={td}></td>
                      <td style={{ ...td, textAlign: 'right', fontWeight: 'bold' }}>{formatCurrency(totalAmount + taxAmount)}</td>
                    </tr>
                  </>
                )}
                {!showTax && (
                  <tr>
                    <td colSpan={4} style={{ ...td, textAlign: 'right', fontWeight: 'bold', paddingRight: '4pt' }}>合計：</td>
                    <td style={{ ...td, textAlign: 'right', fontWeight: 'bold' }}>{formatCurrency(totalAmount)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* 注意事項 */}
          <div style={{ border, padding: '3pt', marginBottom: '3pt', fontSize: FS_BODY, lineHeight: 1.3 }}>
            <div style={{ fontWeight: 'bold', marginBottom: '1pt', fontSize: FS_BODY }}>注意事項：</div>
            <div>1. 請注意客戶送修電腦其內裝所有軟體，有關版權問題一律與本公司無關，特此聲明！</div>
            <div>2. 如有需要安裝新軟體，請客戶自備版權軟體，或由本公司代購。</div>
            <div>3. 客戶取回之產品，三日內同問題應立即告知，逾期無效；不同原因之問題視為計費維修。</div>
            <div>4. 更換、修理之零件保證期限為壹個月。</div>
            <div>5. 客戶送修之產品若為故障品，本公司不負賠償之責任。</div>
          </div>

          {/* 簽收欄 */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', border }}>
            <div style={{ padding: '3pt', display: 'flex', alignItems: 'flex-start', borderRight: '1px solid #1a1a1a', minHeight: '25pt' }}>
              <div style={{ fontWeight: 'bold', fontSize: FS_SMALL, letterSpacing: '1pt' }}>工程師</div>
            </div>
            <div style={{ padding: '3pt', display: 'flex', alignItems: 'flex-start', borderRight: '1px solid #1a1a1a', minHeight: '25pt' }}>
              <div style={{ fontWeight: 'bold', fontSize: FS_SMALL, letterSpacing: '1pt' }}>客戶簽名</div>
            </div>
            <div style={{ padding: '3pt', display: 'flex', alignItems: 'flex-start', flex: 1, minHeight: '25pt' }}>
              <div style={{ fontWeight: 'bold', fontSize: FS_SMALL, letterSpacing: '1pt' }}>日 期：</div>
              <div style={{ fontSize: FS_SMALL, fontWeight: 'bold' }}>{shipment.shipment_date ? formatRocDate(shipment.shipment_date) : ''}</div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

const th: React.CSSProperties = {
  background: '#e5e5e5',
  color: '#1a1a1a',
  padding: '2pt 3pt',
  textAlign: 'left',
  fontSize: FS_BODY,
  letterSpacing: '0.5px',
  border: '1px solid #1a1a1a',
  fontWeight: 'bold',
};

const td: React.CSSProperties = {
  border: '1px solid #1a1a1a',
  padding: '2pt 3pt',
  verticalAlign: 'middle',
  lineHeight: 1.2,
  fontWeight: 'bold',
};