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
            <div className="guide-kicker">一页看懂 · 45° 史诗大战场</div>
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
            整编与升阶
          </button>
          <button className={`dock-tab ${tab === 'controls' ? 'active' : ''}`} onClick={() => setTab('controls')}>
            号令与音效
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
                  <strong>金币（军费核心）</strong>
                  <p>每秒自动涨、杀敌或吸宝获得；用来批量整编出兵、无限升星与提前升纪元。</p>
                </div>
              </div>
              <div className="guide-card">
                <div className="guide-badge" style={{ background: 'rgba(192, 132, 252, 0.18)', color: '#d8b4fe' }}>💎</div>
                <div>
                  <strong>魂晶（高阶兵资源）</strong>
                  <p>击杀敌军与 T2 后自动产出；用来召唤骑兵团、魔牛、巨龙、T5 王牌与升星强化。</p>
                </div>
              </div>
              <div className="guide-card">
                <div className="guide-badge" style={{ background: 'rgba(245, 158, 11, 0.18)', color: '#fde68a' }}>×4团</div>
                <div>
                  <strong>批量整编倍率（底栏右侧）</strong>
                  <p>自由切换「×1队 / ×2营 / ×4团 / 满编」，一次点击拉出十几至几十名士兵整排冲锋。</p>
                </div>
              </div>
              <div className="guide-card">
                <div className="guide-badge" style={{ background: 'rgba(253, 224, 71, 0.18)', color: '#fef08a' }}>✨</div>
                <div>
                  <strong>精粹（永久继承）</strong>
                  <p>每局结算奖励；回主界面点「天赋」永久强化所有种族的血攻、军费、攻速与城防。</p>
                </div>
              </div>
              <div className="guide-card">
                <div className="guide-badge" style={{ background: 'rgba(56, 189, 248, 0.18)', color: '#7dd3fc' }}>T1–T5</div>
                <div>
                  <strong>纪元直开王牌</strong>
                  <p>每 36 秒自动晋升；也可靠战功免费点顶栏「⬆ 升本」或花金币秒升，升到 T5 直接解锁全部 48 兵种王牌军团。</p>
                </div>
              </div>
              <div className="guide-card">
                <div className="guide-badge" style={{ background: 'rgba(239, 68, 68, 0.16)', color: '#fca5a5' }}>🏰</div>
                <div>
                  <strong>主堡绝境反击与 400 同屏</strong>
                  <p>144×44m 大战场，首次跌破 42% 血量触发护城圣盾与禁卫军驰援；斜杠数字如 48/200 表示当前兵力/上限。</p>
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
                    <strong>中军夺旗 · 逆风翻盘</strong>
                    <p>占领战场中央战旗可获 +22% 金/魂收益与 +12% 攻击士气；每 34 秒刷新军资巨兽悬赏或侧翼突袭事件。</p>
                  </div>
                </div>
                <div className="guide-card">
                  <div className="guide-badge" style={{ background: 'rgba(56, 189, 248, 0.2)', color: '#7dd3fc' }}>②</div>
                  <div>
                    <strong>无限升星强化（实时生效）</strong>
                    <p>切到「强化·符文」消耗金币+魂晶升星（可突破 ★10 无限升级），在场同兵种立刻冒光柱同步强化血攻。</p>
                  </div>
                </div>
                <div className="guide-card">
                  <div className="guide-badge" style={{ background: 'rgba(192, 132, 252, 0.2)', color: '#e9d5ff' }}>③</div>
                  <div>
                    <strong>四大硬核克制与军团羁绊</strong>
                    <p>长枪/血镰反骑断冲锋(+50%)、刺客/迅猛龙切后排(+35%)、重弩防空(+40%)、火炮攻城(+35%)；混编触发实时羁绊徽章。</p>
                  </div>
                </div>
                <div className="guide-card">
                  <div className="guide-badge" style={{ background: 'rgba(234, 88, 12, 0.22)', color: '#fed7aa' }}>④</div>
                  <div>
                    <strong>48 兵种自由编队（8 槽）</strong>
                    <p>主界面战前编队与战中「编队·图鉴」均支持按阵营筛选，随时将 48 兵种换入 8 槽并保存阵容。</p>
                  </div>
                </div>
              </div>
              <div className="guide-note">
                🌟 提示：底栏支持「全路 / 北翼 / 中路 / 南翼」三路出兵调度；主界面与菜单可切换「史诗冷兵器 / 星穹科幻」主题。
              </div>
            </div>
          )}

          {tab === 'controls' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="guide-grid">
                <div className="guide-card">
                  <div className="guide-badge" style={{ background: 'rgba(245, 158, 11, 0.16)', color: '#fde68a' }}>⚔</div>
                  <div>
                    <strong>三路调度与批量出兵</strong>
                    <p>底栏右侧选「全路/北翼/中路/南翼」+「×1队..满编」，点兵卡整排派兵；点左上「i」暂停查看真实克制参数。</p>
                  </div>
                </div>
                <div className="guide-card">
                  <div className="guide-badge" style={{ background: 'rgba(34, 197, 94, 0.16)', color: '#86efac' }}>📣</div>
                  <div>
                    <strong>三大军团号令（右下角）</strong>
                    <p>「⚔ 冲锋」全军提速+骑兵挑飞敌兵；「🛡 盾阵」全军减伤 45%+护盾回血；「🏹 箭雨/☄ 轰炸」42 发抛物线覆盖打击。</p>
                  </div>
                </div>
                <div className="guide-card">
                  <div className="guide-badge" style={{ background: 'rgba(56, 189, 248, 0.16)', color: '#7dd3fc' }}>🎥</div>
                  <div>
                    <strong>45° 三档视角与拖动缩放</strong>
                    <p>左下角切换「45°全景 / 冲锋近景 / 高空俯瞰」；单指拖动看整条战线，双指捏合/滚轮缩放，滑偏后点「⌖ 回前线」。</p>
                  </div>
                </div>
                <div className="guide-card">
                  <div className="guide-badge" style={{ background: 'rgba(148, 163, 184, 0.18)', color: '#e2e8f0' }}>⚙</div>
                  <div>
                    <strong>智能托管 &amp; 锁屏防误转</strong>
                    <p>顶栏「自动」一键开启升纪元+批量出兵+自动号令；主界面与菜单可设「锁横屏 / 锁竖屏」防手机误转。</p>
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
            GPU Instanced 军团兵模 + 巨兽/机甲 GLB（CC0-1.0 · Quaternius &amp; KayKit，经 Blender 4.0.2 锻造）· 双主题可实时切换
          </div>
        </div>
      </div>
    </div>
  );
};
