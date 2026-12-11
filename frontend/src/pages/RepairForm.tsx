import { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';

import { repairApi, customerApi, inventoryApi } from '../services/api';
import { extractErrorMessage } from '../utils/errorMessage';
import type { RepairFormData } from '../types';
import { ArrowLeft, Search, X, Bold, Italic, Underline as UnderlineIcon, Strikethrough, List, ListOrdered, Link as LinkIcon, AlertCircle } from 'lucide-react';

const deviceTypes = ['筆電', '桌機', '螢幕', '印表機', '其他'];
const statusOptions = [
  { value: 'pending', label: '待處理' },
  { value: 'processing', label: '處理中' },
  { value: 'completed', label: '已完成' },
  { value: 'cancelled', label: '已取消' },
];

export default function RepairForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isEdit = Boolean(id);

  const [form, setForm] = useState<RepairFormData>({
    customer_id: '',
    device_type: '筆電',
    device_brand: '',
    device_model: '',
    serial_number: '',
    problem: '',
    status: 'pending',
    repair_detail: '',
    cost: undefined,
    parts_used: [],
  });

  // 零件狀態
  // ⚠ partSearch 必須是「陣列」，每列一個搜尋字串（多列零件時索引要對齊）。
  //   舊版宣告成 useState('') 卻當陣列用，spread 會炸。
  const [partsUsed, setPartsUsed] = useState<{ product_id: string; quantity: number }[]>([]);
  const [partSearch, setPartSearch] = useState<string[]>([]);
  const [showPartDropdown, setShowPartDropdown] = useState<number | null>(null);

  // 編輯器是否已初始化過
  const editorInitializedRef = useRef(false);
  // 客戶名稱是否已初始化（獨立於編輯器，因為客戶清單可能比維修單晚載入）
  const customerNameInitializedRef = useRef(false);

  const [customerSearch, setCustomerSearch] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const { data: customers = [] } = useQuery({
    queryKey: ['customers'],
    queryFn: () => customerApi.getAll().then(res => res.data),
  });

  // 零件下拉需要「完整」商品清單在記憶體裡過濾，所以明確帶 limit=500。
  // 不帶參數會用到後端預設 limit=100，導致排序在第 100 名後的商品（例如 INV-A002）
  // 永遠搜不到。
  const { data: inventory = [] } = useQuery({
    queryKey: ['inventory', 'all'],
    queryFn: () => inventoryApi.getAll({ limit: 500 }).then(res => res.data),
  });

  const { data: editData } = useQuery({
    queryKey: ['repair', id],
    queryFn: () => repairApi.getById(id!).then(res => res.data),
    enabled: isEdit,
  });

  // TipTap 作為非受控組件 - 只在初始化時設定一次內容
  const problemEditor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        codeBlock: false,
        blockquote: false,
        horizontalRule: false,
      }),
    ],
    editorProps: {
      attributes: {
        class: 'prose prose-sm max-w-none p-3 min-h-[120px] focus:outline-none',
      },
    },
    onUpdate: ({ editor }) => {
      // 不做任何 state 更新！讓編輯器自己管理內容
    },
  });

  const repairDetailEditor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        codeBlock: false,
        blockquote: false,
        horizontalRule: false,
      }),
    ],
    editorProps: {
      attributes: {
        class: 'prose prose-sm max-w-none p-3 min-h-[120px] focus:outline-none',
      },
    },
    onUpdate: ({ editor }) => {
      // 不做任何 state 更新！讓編輯器自己管理內容
    },
  });

  const filteredCustomers = customers.filter((c: any) => {
    const term = customerSearch.toLowerCase();
    return c.name.toLowerCase().includes(term) || (c.phone && c.phone.includes(term));
  });

  // 點外面關閉下拉
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // 初始化表單資料（只在首次載入時執行一次）
  useEffect(() => {
    if (editData && !editorInitializedRef.current) {
      editorInitializedRef.current = true;
      setForm({
        customer_id: editData.customer_id,
        device_type: editData.device_type,
        device_brand: editData.device_brand || '',
        device_model: editData.device_model || '',
        serial_number: editData.serial_number || '',
        problem: editData.problem || '',
        status: editData.status,
        repair_detail: editData.repair_detail || '',
        cost: editData.cost,
      });
      // 初始化編輯器內容（只做一次）
      if (problemEditor && editData.problem) {
        problemEditor.commands.setContent(editData.problem);
      }
      if (repairDetailEditor && editData.repair_detail) {
        repairDetailEditor.commands.setContent(editData.repair_detail);
      }
      // 初始化使用零件
      if (editData.parts_used) {
        setPartsUsed(editData.parts_used);
        // ⚠ partSearch 也要同步初始化，否則編輯舊維修單時每列搜尋框都是空的
        //   （索引對不上，下拉也找不到對應的關鍵字）
        setPartSearch(editData.parts_used.map(() => ''));
      }
    }
  }, [editData, customers, problemEditor, repairDetailEditor]);

  // 客戶名稱初始化：客戶清單（customers）可能比維修單（editData）晚載入，
  // 所以不能放在上面的初始化 effect 裡，否則 customers 為空時就永遠不會補上，
  // 造成「編輯維修單時客戶欄位是空的」（2026-11-17 發現）。
  useEffect(() => {
    if (!editData || customerNameInitializedRef.current) return;
    const cust = customers.find((c: any) => c.id === editData.customer_id);
    if (cust) {
      customerNameInitializedRef.current = true;
      setCustomerSearch(cust.name);
    }
  }, [editData, customers]);

  const [errorMsg, setErrorMsg] = useState('');

  const mutation = useMutation({
    mutationFn: (data: RepairFormData) =>
      isEdit ? repairApi.update(id!, data) : repairApi.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['repairs'] });
      navigate('/repairs');
    },
    onError: (err: any) => setErrorMsg(extractErrorMessage(err, '儲存失敗，請稍後再試')),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    // 直接從編輯器讀取內容，不依賴 state
    const problemText = problemEditor?.getHTML() || form.problem || '';
    const repairDetailText = repairDetailEditor?.getHTML() || form.repair_detail || '';
    const formData = {
      ...form,
      problem: problemText,
      repair_detail: repairDetailText,
      parts_used: partsUsed,
    };
    mutation.mutate(formData);
  };

  const ToolbarButton = ({ onClick, active, children, title }: { onClick: () => void; active?: boolean; children: React.ReactNode; title?: string }) => (
    <button
      type="button"
      onMouseDown={(e) => { e.preventDefault(); onClick(); }}
      className={`p-1.5 rounded hover:bg-gray-100 ${active ? 'bg-gray-200 text-blue-600' : 'text-gray-600'}`}
      title={title}
    >
      {children}
    </button>
  );

  const RichTextField = ({ editor, label }: { editor: ReturnType<typeof useEditor>; label: string }) => (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      {editor && (
        <div className="border border-gray-300 rounded-lg overflow-hidden bg-white mb-10">
          <div className="flex items-center gap-0.5 border-b border-gray-200 p-1.5 bg-gray-50 flex-wrap">
            <ToolbarButton onClick={() => editor.chain().focus().toggleBold().run()} active={editor.isActive('bold')} title="粗體">
              <Bold size={16} />
            </ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleItalic().run()} active={editor.isActive('italic')} title="斜體">
              <Italic size={16} />
            </ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleUnderline().run()} active={editor.isActive('underline')} title="底線">
              <UnderlineIcon size={16} />
            </ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleStrike().run()} active={editor.isActive('strike')} title="刪除線">
              <Strikethrough size={16} />
            </ToolbarButton>
            <span className="w-px h-5 bg-gray-300 mx-1" />
            <ToolbarButton onClick={() => editor.chain().focus().toggleBulletList().run()} active={editor.isActive('bulletList')} title="項目符號">
              <List size={16} />
            </ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleOrderedList().run()} active={editor.isActive('orderedList')} title="編號">
              <ListOrdered size={16} />
            </ToolbarButton>
            <span className="w-px h-5 bg-gray-300 mx-1" />
            <ToolbarButton onClick={() => {
              const url = window.prompt('輸入連結 URL');
              if (url) editor.chain().focus().setLink({ href: url }).run();
            }} active={editor.isActive('link')} title="連結">
              <LinkIcon size={16} />
            </ToolbarButton>
          </div>
          <EditorContent editor={editor} />
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="flex items-center gap-4">
        <Link to="/repairs" className="p-2 hover:bg-gray-100 rounded-lg">
          <ArrowLeft size={24} />
        </Link>
        <h1 className="text-2xl font-bold text-gray-900">{isEdit ? '編輯維修單' : '新增維修單'}</h1>
      </div>

      <form onSubmit={handleSubmit} className="card p-6 space-y-4">
        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
            <AlertCircle size={18} className="flex-shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">客戶 *</label>
          <div className="relative" ref={dropdownRef}>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
              <input
                type="text"
                className="input pl-9 pr-8"
                placeholder="搜尋客戶名稱或電話..."
                value={showDropdown || customerSearch ? customerSearch : ''}
                onChange={(e) => {
                  setCustomerSearch(e.target.value);
                  setShowDropdown(true);
                }}
                onFocus={() => setShowDropdown(true)}
                required={!form.customer_id}
              />
              {customerSearch && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomerSearch('');
                    setForm({ ...form, customer_id: '' });
                    setShowDropdown(false);
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  <X size={16} />
                </button>
              )}
            </div>
            {showDropdown && (
              <ul className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-60 overflow-y-auto">
                {filteredCustomers.length === 0 ? (
                  <li className="px-4 py-2 text-gray-500 text-sm">找不到客戶</li>
                ) : (
                  filteredCustomers.map((c: any) => (
                    <li
                      key={c.id}
                      className="px-4 py-2 hover:bg-gray-50 cursor-pointer text-sm"
                      onClick={() => {
                        setForm({ ...form, customer_id: c.id });
                        setCustomerSearch(c.name);
                        setShowDropdown(false);
                      }}
                    >
                      <span className="font-medium">{c.name}</span>
                      <span className="text-gray-400 ml-2">{c.phone}</span>
                    </li>
                  ))
                )}
              </ul>
            )}
          </div>
          {!form.customer_id && (
            <p className="text-xs text-red-500 mt-1">請選擇客戶</p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">裝置類型 *</label>
            <select
              className="input"
              value={form.device_type}
              onChange={(e) => setForm({...form, device_type: e.target.value})}
            >
              {deviceTypes.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">狀態</label>
            <select
              className="input"
              value={form.status}
              onChange={(e) => setForm({...form, status: e.target.value as any})}
            >
              {statusOptions.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">品牌</label>
            <input
              type="text"
              className="input"
              value={form.device_brand}
              onChange={(e) => setForm({...form, device_brand: e.target.value})}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">型號</label>
            <input
              type="text"
              className="input"
              value={form.device_model}
              onChange={(e) => setForm({...form, device_model: e.target.value})}
            />
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">序號</label>
          <input
            type="text"
            className="input"
            value={form.serial_number}
            onChange={(e) => setForm({...form, serial_number: e.target.value})}
          />
        </div>
        <RichTextField editor={problemEditor} label="問題描述 *" />
        <RichTextField editor={repairDetailEditor} label="維修過程" />
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">維修費用</label>
          <input
            type="number"
            className="input"
            value={form.cost || ''}
            onChange={(e) => setForm({...form, cost: e.target.value ? Number(e.target.value) : undefined})}
          />
        </div>

        {/* 使用零件 */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="block text-sm font-medium text-gray-700">使用零件</label>
            <button
              type="button"
              onClick={() => {
                setPartsUsed([...partsUsed, { product_id: '', quantity: 1 }]);
                setPartSearch([...partSearch, '']);
              }}
              className="text-sm text-primary-600 hover:text-primary-700"
            >
              + 新增零件
            </button>
          </div>
          {partsUsed.length === 0 ? (
            <p className="text-sm text-gray-400">尚無使用零件</p>
          ) : (
            <div className="space-y-2">
              {partsUsed.map((part, idx) => {
                const product = inventory.find((p: any) => p.id === part.product_id);
                const keyword = (partSearch[idx] || '').toLowerCase();
                const filtered = keyword
                  ? inventory.filter((p: any) =>
                      (p.product_name || '').toLowerCase().includes(keyword) ||
                      (p.product_code || '').toLowerCase().includes(keyword)
                    )
                  : inventory;
                const subtotal = product ? product.selling_price * part.quantity : 0;
                return (
                  <div key={idx} className="flex gap-2 items-start">
                    <div className="relative flex-1">
                      <div className="relative">
                        <input
                          type="text"
                          className="input pr-8"
                          placeholder="搜尋零件名稱或編號..."
                          value={partSearch[idx] || ''}
                          onChange={(e) => {
                            const updated = [...partSearch];
                            updated[idx] = e.target.value;
                            setPartSearch(updated);
                            setShowPartDropdown(idx);
                          }}
                          onFocus={() => setShowPartDropdown(idx)}
                        />
                        <Search size={14} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400" />
                      </div>
                      {showPartDropdown === idx && filtered.length > 0 && (
                        <div className="absolute z-10 w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-lg max-h-60 overflow-y-auto">
                          {filtered.slice(0, 50).map((p: any) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                const updated = [...partsUsed];
                                updated[idx] = { ...updated[idx], product_id: p.id };
                                setPartsUsed(updated);
                                const updatedSearch = [...partSearch];
                                updatedSearch[idx] = '';
                                setPartSearch(updatedSearch);
                                setShowPartDropdown(null);
                              }}
                              className="w-full text-left px-3 py-2 hover:bg-gray-100 border-b border-gray-100 last:border-b-0"
                            >
                              <div className="text-sm text-gray-900">{p.product_name}</div>
                              <div className="text-xs text-gray-500 flex gap-2 mt-0.5">
                                {p.product_code && <span>編號: {p.product_code}</span>}
                                <span>庫存: {p.quantity}</span>
                                <span>${p.selling_price?.toLocaleString()}</span>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                      {product && (
                        <div className="text-xs text-gray-500 mt-1 flex gap-2 flex-wrap">
                          {product.product_code && <span>編號: {product.product_code}</span>}
                          <span>單價: ${product.selling_price?.toLocaleString()}</span>
                          <span>庫存: {product.quantity}</span>
                        </div>
                      )}
                    </div>
                    <div className="w-20">
                      <input
                        type="number"
                        className="input"
                        min="1"
                        value={part.quantity}
                        onChange={(e) => {
                          const updated = [...partsUsed];
                          updated[idx] = { ...updated[idx], quantity: Number(e.target.value) || 1 };
                          setPartsUsed(updated);
                        }}
                      />
                      {product && (
                        <div className="text-xs text-gray-500 mt-1 text-right">
                          小計 ${subtotal.toLocaleString()}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPartsUsed(partsUsed.filter((_, i) => i !== idx));
                        setPartSearch(partSearch.filter((_, i) => i !== idx));
                      }}
                      className="text-red-500 hover:text-red-700 p-2 mt-1"
                    >
                      <X size={16} />
                    </button>
                  </div>
                );
              })}
              {partsUsed.length > 0 && (() => {
                const total = partsUsed.reduce((sum, part) => {
                  const p = inventory.find((x: any) => x.id === part.product_id);
                  return sum + (p ? p.selling_price * part.quantity : 0);
                }, 0);
                return (
                  <div className="text-right text-sm text-gray-700 pt-2 border-t border-gray-200">
                    零件合計：<span className="font-semibold text-primary-600">${total.toLocaleString()}</span>
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        <div className="flex gap-3 pt-4">
          <button type="submit" className="btn btn-primary" disabled={mutation.isPending}>
            {mutation.isPending ? '儲存中...' : '儲存'}
          </button>
          <Link to="/repairs" className="btn btn-secondary">取消</Link>
        </div>
      </form>
    </div>
  );
}
