import React, { useState } from 'react';
import { ARMOR_TYPE_LABELS, COUNTER_MATRIX, DAMAGE_TYPE_LABELS } from '../core/formulas';
import { TRAIT_LIST } from '../data/traits';
import { SOUND_GUIDE_ITEMS } from '../render/AudioManager';

type GuideTab = 'icons' | 'growth' | 'controls' | 'rules';

interface GuidePageProps {
  inBattle: boolean;
  onClose: () => void;
  onPreviewSound: (sound: string) => void;
}

export const GuidePage: React.FC<GuidePageProps> = ({ inBattle, onClose, onPreviewSound }) => {
  const [tab, setTab] = useState<GuideTab>('icons');

  return (
    <div className="guide-backdrop" onClick={onClose}>
      <div className="guide-shell" onClick={(e) => e.stopPropagation()}>
        <header className="guide-header">
          <div>
            <div className="guide-kicker">一页看懂 · 不再盲点</div>
            <h2 className="guide-title">📖 玩法说明</h2>
          </div>
          <button className="btn-gold" style={{ minHeight: 34, padding: '0 14px' }} onClick={onClose}>
            {inBattle ? '返回战场' : '返回主界面'}
          </button>
        </header>

        <nav className="guide-tabs">
          <button className={`dock-tab ${tab === 'icons' ? 'active' : ''}`} onClick={() => setTab('icons')}>
            核心图标
          </button>
          <button className={`dock-tab ${tab === 'growth' ? 'active' : ''}`} onClick={() => setTab('growth')}>
            变强与合成
          </button>
          <button className={`dock-tab ${tab === 'controls' ? 'active' : ''}`} onClick={() => setTab('controls')}>
            操作与音效
          </button>
          <button className={`dock-tab ${tab === 'rules' ? 'active' : ''}`} onClick={() => setTab('rules')}>
            克制与词条
          </button>
        </nav>

        <div className="guide-body">
          {tab === 'icons' && (
            <div className="guide-grid">
              <div className="guide-card">
                <div className="guide-badge" style={{ background: 'rgba(250, 204, 21, 0.16)', color: '#fde047' }}>🪙</div>
                <div>
                  <strong>金币（主要货币）</strong>
                  <p>每秒自动涨、杀敌或吸宝获得；用来出兵、升星强化与神话合成。</p>
                </div>
              </div>
              <div className="guide-card">
                <div className="guide-badge" style={{ background: 'rgba(192, 132, 252, 0.18)', color: '#d8b4fe' }}>💎</div>
                <div>
                  <strong>魂晶（高阶兵货币）</strong>
                  <p>击杀敌军与 T2 后自动产出；用来召唤圣骑/魔牛/巨龙与升星。</p>
                </div>
              </div>
              <div className="guide-card">
                <div className="guide-badge" style={{ background: 'rgba(249, 115, 22, 0.18)', color: '#fdba74' }}>🔥</div>
                <div>
                  <strong>融合核（稀缺素材）</strong>
                  <p>混编开局送 1 枚，击杀首领/精英或纪元选卡掉落；用于锻造 6 大神话兵种。</p>
                </div>
              </div>
              <div className="guide-card">
                <div className="guide-badge" style={{ background: 'rgba(253, 224, 71, 0.18)', color: '#fef08a' }}>✨</div>
                <div>
                  <strong>精粹（永久继承）</strong>
                  <p>每局结算与首次合成奖励；回主界面点「全族通用天赋」永久强化所有对局。</p>
                </div>
              </div>
              <div className="guide-card">
                <div className="guide-badge" style={{ background: 'rgba(56, 189, 248, 0.18)', color: '#7dd3fc' }}>T1–T5</div>
                <div>
                  <strong>纪元与战功进度</strong>
                  <p>45秒自动升本；杀敌攒战功可免费点顶栏「⬆ 升本」，也可随时直接花金币秒升本，高关开局自带更高纪元。</p>
                </div>
              </div>
              <div className="guide-card">
                <div className="guide-badge" style={{ background: 'rgba(239, 68, 68, 0.16)', color: '#fca5a5' }}>🏰</div>
                <div>
                  <strong>主堡血量与人口</strong>
                  <p>蓝色「我堡」vs 红色「敌堡」，拆毁敌堡获胜；斜杠数字如 10/120 表示在场人数/上限。</p>
                </div>
              </div>
            </div>
          )}

          {tab === 'growth' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="guide-grid">
                <div className="guide-card">
                  <div className="guide-badge" style={{ background: 'rgba(245, 158, 11, 0.2)', color: '#fde047' }}>①</div>
                  <div>
                    <strong>三合一精英合体（合体★）</strong>
                    <p>场内同一种普通兵存活 ≥ 3 个时，召唤卡右上角亮起「合体★」；点击合成 1 名 1.5× 大体型精英并震退周围敌军。</p>
                  </div>
                </div>
                <div className="guide-card">
                  <div className="guide-badge" style={{ background: 'rgba(56, 189, 248, 0.2)', color: '#7dd3fc' }}>②</div>
                  <div>
                    <strong>升星强化（场内实时生效）</strong>
                    <p>切到「强化·词条」消耗金币+魂晶升星（最高 ★10），已上场的同兵种会立刻冒光柱并同步提升血攻。</p>
                  </div>
                </div>
                <div className="guide-card">
                  <div className="guide-badge" style={{ background: 'rgba(192, 132, 252, 0.2)', color: '#e9d5ff' }}>③</div>
                  <div>
                    <strong>战利品符文镶嵌（2 槽装卸）</strong>
                    <p>击杀掉落白/蓝/紫/金品质词条卷轴；点兵种「词条/符文」即可装卸，随时替换零损耗。</p>
                  </div>
                </div>
                <div className="guide-card">
                  <div className="guide-badge" style={{ background: 'rgba(234, 88, 12, 0.22)', color: '#fed7aa' }}>④</div>
                  <div>
                    <strong>6 大跨阶神话合成</strong>
                    <p>集齐前置兵种（在场或升到指定星级）+ 融合核，在「神话合成」锻造终极单位，解锁后可直接点「出战」。</p>
                  </div>
                </div>
              </div>
              <div className="guide-note">
                🌟 提示：主界面的「全族通用天赋」（21 项）对所有种族同时生效；想自由混搭三大阵营主力推荐开局选「万界混编」。
              </div>
            </div>
          )}

          {tab === 'controls' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="guide-grid">
                <div className="guide-card">
                  <div className="guide-badge" style={{ background: 'rgba(245, 158, 11, 0.16)', color: '#fde68a' }}>⚔</div>
                  <div>
                    <strong>出兵与查看参数</strong>
                    <p>点底栏卡片派兵（有冷却遮罩）；点卡片左上角小「i」暂停战局并查看真实 DPS、护甲与符文槽。</p>
                  </div>
                </div>
                <div className="guide-card">
                  <div className="guide-badge" style={{ background: 'rgba(34, 197, 94, 0.16)', color: '#86efac' }}>✨</div>
                  <div>
                    <strong>指挥官主动技（右下角）</strong>
                    <p>「☄ 流星」轰炸敌前排并眩晕灼烧；「✨ 圣光」全军回血加盾；有掉落物时出现「🧲 吸宝」一键收取。</p>
                  </div>
                </div>
                <div className="guide-card">
                  <div className="guide-badge" style={{ background: 'rgba(56, 189, 248, 0.16)', color: '#7dd3fc' }}>👆</div>
                  <div>
                    <strong>视角移动与缩放</strong>
                    <p>单指左右拖动看整条战线，双指捏合（或滚轮）自由缩放；滑偏后点左下角「⌖ 回前线」一键复位。</p>
                  </div>
                </div>
                <div className="guide-card">
                  <div className="guide-badge" style={{ background: 'rgba(148, 163, 184, 0.18)', color: '#e2e8f0' }}>⚙</div>
                  <div>
                    <strong>战术菜单 & 安卓全屏 App</strong>
                    <p>直接横拿手机自动横屏即可畅玩；若想隐藏浏览器地址栏，点浏览器菜单「添加到主屏幕」以独立 App 打开，无系统弹窗遮挡。</p>
                  </div>
                </div>
              </div>

              <div>
                <div className="guide-section-title">🔊 关键音效对照（点击即可试听含义）</div>
                <div className="sound-pill-grid">
                  {SOUND_GUIDE_ITEMS.map((item) => (
                    <button
                      key={item.sound}
                      className="sound-pill-btn"
                      onClick={() => onPreviewSound(item.sound)}
                    >
                      <span style={{ fontSize: 15 }}>{item.emoji}</span>
                      <div style={{ textAlign: 'left', minWidth: 0 }}>
                        <div style={{ fontSize: 11.5, fontWeight: 800, color: '#fde68a' }}>{item.label}</div>
                        <div style={{ fontSize: 10, color: '#cbd5e1', lineHeight: 1.25 }}>{item.desc}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'rules' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="row-card">
                <strong style={{ fontSize: 12, color: '#fde68a' }}>伤害 × 护甲克制倍率表</strong>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11, textAlign: 'center' }}>
                  <thead>
                    <tr style={{ color: '#fde68a' }}>
                      <th>伤害\护甲</th>
                      <th>轻甲</th>
                      <th>重甲</th>
                      <th>巨兽</th>
                      <th>魔甲</th>
                      <th>建筑</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(['physical', 'magic', 'siege', 'true'] as const).map((dt) => (
                      <tr key={dt} style={{ borderTop: '1px solid rgba(148,163,184,0.2)' }}>
                        <td style={{ fontWeight: 800, padding: '4px 0' }}>{DAMAGE_TYPE_LABELS[dt]}</td>
                        {(['light', 'heavy', 'behemoth', 'magic', 'building'] as const).map((at) => {
                          const v = COUNTER_MATRIX[dt][at];
                          const col = v >= 1.25 ? '#4ade80' : v <= 0.85 ? '#f87171' : '#e2e8f0';
                          return (
                            <td key={at} style={{ color: col, fontWeight: 700 }}>
                              {v.toFixed(2)}×
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div style={{ fontSize: 10, color: '#94a3b8' }}>
                  减伤公式：物理 = 100 / (100 + 护甲 - 破甲)；魔法 = 100 / (100 + 魔抗)；真实伤害无视防御（{ARMOR_TYPE_LABELS.building}最怕攻城伤害）。
                </div>
              </div>

              <div className="guide-section-title">20 项真实生效语义词条公式</div>
              <div className="guide-grid">
                {TRAIT_LIST.map((t) => (
                  <div className="row-card" key={t.id} style={{ borderColor: t.color, background: t.bgColor }}>
                    <div className="row-card-head">
                      <strong style={{ color: t.color, fontSize: 11.5 }}>【{t.name}】</strong>
                      <span style={{ fontSize: 9.5, color: '#e2e8f0', fontFamily: 'monospace' }}>{t.formulaText}</span>
                    </div>
                    <div style={{ fontSize: 10, color: '#f1f5f9', lineHeight: 1.3 }}>{t.description}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="guide-credits">
            3D 模型源自 Quaternius &amp; KayKit（CC0-1.0），经 Blender 4.0.2 瘦身锻造 · 二期可扩展云存档
          </div>
        </div>
      </div>
    </div>
  );
};
