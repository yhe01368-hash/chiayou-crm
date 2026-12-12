import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { inventoryApi, productCategoryApi } from '../services/api';
import type { InventoryItem, ProductCategoryNode } from '../types';
import { Plus, Search, Edit2, Trash2, ArrowUp, ArrowDown, AlertTriangle, FolderTree } from 'lucide-react';

export default function InventoryList() {
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [showLowStock, setShowLowStock] = useState(searchParams.get('low_stock') === 'true');
  const queryClient = useQueryClient();

  // 分類篩選：主項目 → 子項目（兩層）
  const [mainCat, setMainCat] = useState('');
  const [subCat, setSubCat] = useState('');

  const { data: tree = [] } = useQuery({
    queryKey: ['product-categories', 'tree'],
    queryFn: () => productCategoryApi.getTree().then(res => res.data as ProductCategoryNode[]),
  });

  // 實際送給後端的篩選：優先子項目，否則主項目
  const categoryIdFilter = subCat || mainCat || undefined;

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['inventory', categoryIdFilter, search, showLowStock],
    queryFn: () => inventoryApi.getAll({
      category_id: categoryIdFilter,
      search: search || undefined,
      low_stock: showLowStock || undefined,
      // ⚠ 2026-12-13：一定要帶 limit=500。
      //  庫存有 137 筆，後端預設只回 100 筆 → 第 100 名以後的商品
      //  （例如 INV-019）在列表裡永遠看不到，會讓人以為商品不存在。
      limit: 500,
    }).then(res => res.data),
  });

  const adjustMutation = useMutation({
    mutationFn: ({ id, quantity }: { id: string; quantity: number }) =>
      inventoryApi.adjustStock(id, quantity),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['inventory'] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => inventoryApi.delete(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['inventory'] }),
  });

  const selectedMain = tree.find(m => m.id === mainCat);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <h1 className="text-2xl font-bold text-gray-900">庫存管理</h1>
        <div className="flex gap-2">
          <Link to="/product-categories" className="btn btn-secondary flex items-center gap-2">
            <FolderTree size={16} /> 商品分類
          </Link>
          <Link to="/inventory/new" className="btn btn-primary flex items-center gap-2">
            <Plus size={20} /> 新增商品
          </Link>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={20} />
          <input
            type="text"
            placeholder="搜尋商品..."
            className="input pl-10"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          <button
            onClick={() => setShowLowStock(!showLowStock)}
            className={`px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-1 ${
              showLowStock ? 'bg-red-600 text-white' : 'bg-gray-100 text-gray-700'
            }`}
          >
            <AlertTriangle size={16} /> 低庫存
          </button>
        </div>
      </div>

      {/* Category filter — 兩層 */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-gray-700">分類</span>
          {(mainCat || subCat) && (
            <button
              onClick={() => { setMainCat(''); setSubCat(''); }}
              className="text-xs text-blue-600 hover:text-blue-700"
            >
              清除篩選
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => { setMainCat(''); setSubCat(''); }}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              mainCat === '' ? 'bg-primary-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            全部
          </button>
          {tree.map((m) => (
            <button
              key={m.id}
              onClick={() => { setMainCat(m.id); setSubCat(''); }}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                mainCat === m.id && !subCat
                  ? 'bg-primary-600 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {m.name}
              {m.children.length > 0 && (
                <span className="ml-1 text-xs opacity-70">({m.children.length})</span>
              )}
            </button>
          ))}
        </div>

        {/* 子項目：只有選了主項目才顯示 */}
        {selectedMain && selectedMain.children.length > 0 && (
          <div className="flex flex-wrap gap-2 pl-4 border-l-2 border-gray-200">
            <button
              onClick={() => setSubCat('')}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                subCat === '' ? 'bg-primary-500 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              全部
            </button>
            {selectedMain.children.map((c) => (
              <button
                key={c.id}
                onClick={() => setSubCat(c.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  subCat === c.id
                    ? 'bg-primary-500 text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Inventory list */}
      {isLoading ? (
        <div className="animate-pulse space-y-4">
          {[1,2,3].map(i => <div key={i} className="h-20 bg-gray-200 rounded-xl" />)}
        </div>
      ) : items.length === 0 ? (
        <div className="card p-12 text-center text-gray-500">尚無商品資料</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="text-left text-sm text-gray-500 border-b">
                <th className="pb-3 font-medium">商品編號</th>
                <th className="pb-3 font-medium">商品名稱</th>
                <th className="pb-3 font-medium">分類</th>
                <th className="pb-3 font-medium text-right">庫存</th>
                <th className="pb-3 font-medium text-right">成本</th>
                <th className="pb-3 font-medium text-right">售價</th>
                <th className="pb-3 font-medium">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((item: InventoryItem) => (
                <tr key={item.id} className="text-sm">
                  <td className="py-3 font-mono text-gray-600">{item.product_code}</td>
                  <td className="py-3 font-medium">
                    <div className="flex items-center gap-2">
                      {item.is_low_stock && <AlertTriangle size={16} className="text-red-500" />}
                      {item.product_name}
                    </div>
                  </td>
                  <td className="py-3 text-gray-500">
                    {item.category_main ? (
                      <span>
                        <span className="text-gray-700">{item.category_main}</span>
                        {item.category_sub && (
                          <span className="text-gray-400"> / {item.category_sub}</span>
                        )}
                      </span>
                    ) : (
                      <span className="text-gray-400">{item.category}</span>
                    )}
                  </td>
                  <td className="py-3 text-right">
                    <span className={item.is_low_stock ? 'text-red-600 font-medium' : ''}>
                      {item.quantity} {item.unit}
                    </span>
                  </td>
                  <td className="py-3 text-right text-gray-500">
                    {item.cost_price ? `NT$${Number(item.cost_price).toLocaleString()}` : '-'}
                  </td>
                  <td className="py-3 text-right text-gray-700 font-medium">NT${Number(item.selling_price).toLocaleString()}</td>
                  <td className="py-3">
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => adjustMutation.mutate({ id: item.id, quantity: -1 })}
                        className="p-1.5 hover:bg-gray-100 rounded"
                        title="減少庫存"
                      >
                        <ArrowDown size={16} className="text-red-500" />
                      </button>
                      <button
                        onClick={() => adjustMutation.mutate({ id: item.id, quantity: 1 })}
                        className="p-1.5 hover:bg-gray-100 rounded"
                        title="增加庫存"
                      >
                        <ArrowUp size={16} className="text-green-500" />
                      </button>
                      <Link to={`/inventory/${item.id}/edit`} className="p-1.5 hover:bg-gray-100 rounded">
                        <Edit2 size={16} />
                      </Link>
                      <button
                        onClick={() => deleteMutation.mutate(item.id)}
                        className="p-1.5 hover:bg-gray-100 rounded text-red-500"
                        disabled={deleteMutation.isPending}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
