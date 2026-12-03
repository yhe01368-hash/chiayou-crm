import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { productCategoryApi } from '../services/api';
import type { ProductCategoryNode } from '../types';
import { extractErrorMessage } from '../utils/errorMessage';
import { Plus, Trash2, Pencil, FolderTree, X } from 'lucide-react';

/**
 * 商品分類管理（主項目 / 子項目）
 *
 * 這頁存在的目的：新增/修改商品分類不用改程式碼。
 * 之後想加新的主項目或子項目，直接在這裡加就好。
 */
export default function ProductCategoryList() {
  const queryClient = useQueryClient();
  const [errorMsg, setErrorMsg] = useState('');

  const { data: tree = [], isLoading } = useQuery({
    queryKey: ['product-categories', 'tree'],
    queryFn: () => productCategoryApi.getTree().then(res => res.data as ProductCategoryNode[]),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['product-categories'] });
    queryClient.invalidateQueries({ queryKey: ['inventory'] });
  };

  const createMutation = useMutation({
    mutationFn: (data: { name: string; parent_id: string | null; sort_order: number }) =>
      productCategoryApi.create(data),
    onSuccess: () => { invalidate(); setErrorMsg(''); },
    onError: (err: any) => setErrorMsg(extractErrorMessage(err, '新增分類失敗')),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => productCategoryApi.update(id, data),
    onSuccess: () => { invalidate(); setErrorMsg(''); },
    onError: (err: any) => setErrorMsg(extractErrorMessage(err, '更新分類失敗')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => productCategoryApi.delete(id),
    onSuccess: () => { invalidate(); setErrorMsg(''); },
    onError: (err: any) => setErrorMsg(extractErrorMessage(err, '刪除分類失敗')),
  });

  // ── 新增主項目 ──
  const [newMain, setNewMain] = useState('');

  // ── 新增子項目（記錄是哪個主項目）──
  const [addingChildFor, setAddingChildFor] = useState<string | null>(null);
  const [newChild, setNewChild] = useState('');

  // ── 編輯名稱 ──
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const handleAddMain = () => {
    const name = newMain.trim();
    if (!name) return;
    createMutation.mutate({ name, parent_id: null, sort_order: tree.length });
    setNewMain('');
  };

  const handleAddChild = (mainId: string) => {
    const name = newChild.trim();
    if (!name) return;
    createMutation.mutate({ name, parent_id: mainId, sort_order: 0 });
    setNewChild('');
    setAddingChildFor(null);
  };

  const handleRename = (id: string) => {
    const name = editingName.trim();
    if (!name) return;
    updateMutation.mutate({ id, data: { name } });
    setEditingId(null);
    setEditingName('');
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
          <FolderTree size={24} /> 商品分類管理
        </h1>
        <p className="text-sm text-gray-500 mt-1">
          商品分類分兩層：主項目 → 子項目。商品可以只選主項目，或再細分到子項目。
        </p>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
          <X size={18} className="flex-shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 新增主項目 */}
      <div className="card p-4">
        <h2 className="text-sm font-semibold text-gray-700 mb-3">新增主項目</h2>
        <div className="flex gap-2">
          <input
            type="text"
            className="input flex-1"
            placeholder="例如：電腦週邊"
            value={newMain}
            onChange={(e) => setNewMain(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleAddMain(); }}
          />
          <button
            onClick={handleAddMain}
            disabled={!newMain.trim() || createMutation.isPending}
            className="btn btn-primary flex items-center gap-1"
          >
            <Plus size={16} /> 新增
          </button>
        </div>
      </div>

      {/* 分類樹 */}
      {isLoading ? (
        <div className="animate-pulse space-y-3">
          {[1, 2, 3].map(i => <div key={i} className="h-16 bg-gray-200 rounded-xl" />)}
        </div>
      ) : tree.length === 0 ? (
        <div className="card p-12 text-center text-gray-500">
          尚未建立任何分類，請先在上面新增一個主項目。
        </div>
      ) : (
        <div className="space-y-3">
          {tree.map((main) => (
            <div key={main.id} className="card overflow-hidden">
              {/* 主項目列 */}
              <div className="flex items-center gap-2 p-4 bg-gray-50 border-b border-gray-200">
                {editingId === main.id ? (
                  <>
                    <input
                      type="text"
                      className="input flex-1"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') handleRename(main.id); }}
                      autoFocus
                    />
                    <button onClick={() => handleRename(main.id)} className="btn btn-primary btn-sm">存</button>
                    <button onClick={() => setEditingId(null)} className="btn btn-secondary btn-sm">取消</button>
                  </>
                ) : (
                  <>
                    <span className="font-semibold text-gray-900">{main.name}</span>
                    <span className="text-xs text-gray-400 bg-gray-200 px-2 py-0.5 rounded">
                      主項目
                    </span>
                    <span className="text-xs text-gray-400">
                      （{main.children.length} 個子項目）
                    </span>
                    <div className="flex-1" />
                    <button
                      onClick={() => {
                        setEditingId(main.id);
                        setEditingName(main.name);
                      }}
                      className="p-1.5 hover:bg-gray-200 rounded"
                      title="改名"
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      onClick={() => {
                        if (confirm(`確定要刪除主項目「${main.name}」嗎？\n底下商品的分類會變成「未分類」，商品本身不會被刪除。`)) {
                          deleteMutation.mutate(main.id);
                        }
                      }}
                      className="p-1.5 hover:bg-gray-100 rounded text-red-500"
                      title="刪除"
                    >
                      <Trash2 size={16} />
                    </button>
                  </>
                )}
              </div>

              {/* 子項目 */}
              <div className="p-3 space-y-1.5">
                {main.children.length === 0 && (
                  <p className="text-sm text-gray-400 px-2 py-1">（尚無子項目）</p>
                )}
                {main.children.map((sub) => (
                  <div key={sub.id} className="flex items-center gap-2 pl-6 pr-2 py-1.5 rounded hover:bg-gray-50">
                    <span className="text-gray-400 text-xs">└</span>
                    {editingId === sub.id ? (
                      <>
                        <input
                          type="text"
                          className="input flex-1"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') handleRename(sub.id); }}
                          autoFocus
                        />
                        <button onClick={() => handleRename(sub.id)} className="btn btn-primary btn-sm">存</button>
                        <button onClick={() => setEditingId(null)} className="btn btn-secondary btn-sm">取消</button>
                      </>
                    ) : (
                      <>
                        <span className="text-gray-800">{sub.name}</span>
                        <div className="flex-1" />
                        <button
                          onClick={() => {
                            setEditingId(sub.id);
                            setEditingName(sub.name);
                          }}
                          className="p-1.5 hover:bg-gray-200 rounded"
                          title="改名"
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          onClick={() => {
                            if (confirm(`確定要刪除子項目「${sub.name}」嗎？`)) {
                              deleteMutation.mutate(sub.id);
                            }
                          }}
                          className="p-1.5 hover:bg-gray-100 rounded text-red-500"
                          title="刪除"
                        >
                          <Trash2 size={16} />
                        </button>
                      </>
                    )}
                  </div>
                ))}

                {/* 新增子項目 */}
                {addingChildFor === main.id ? (
                  <div className="flex gap-2 pl-6 pt-1">
                    <input
                      type="text"
                      className="input flex-1"
                      placeholder="子項目名稱，例如：列印相關"
                      value={newChild}
                      onChange={(e) => setNewChild(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') handleAddChild(main.id); }}
                      autoFocus
                    />
                    <button
                      onClick={() => handleAddChild(main.id)}
                      disabled={!newChild.trim()}
                      className="btn btn-primary btn-sm"
                    >
                      新增
                    </button>
                    <button
                      onClick={() => { setAddingChildFor(null); setNewChild(''); }}
                      className="btn btn-secondary btn-sm"
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => { setAddingChildFor(main.id); setNewChild(''); }}
                    className="pl-6 pt-1 text-sm text-blue-600 hover:text-blue-700 flex items-center gap-1"
                  >
                    <Plus size={14} /> 新增子項目
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
