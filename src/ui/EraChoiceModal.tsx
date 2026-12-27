import React from 'react';
import { EraChoiceCard } from '../core/types';
import { RUNE_RARITY_META } from '../data/runes';

interface EraChoiceModalProps {
  era: number;
  choices: EraChoiceCard[];
  onPick: (id: string) => void;
}

export const EraChoiceModal: React.FC<EraChoiceModalProps> = ({ era, choices, onPick }) => {
  if (choices.length === 0) return null;
  return (
    <div className="modal-backdrop">
      <div className="modal-panel">
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 11, color: '#f59e0b', fontWeight: 800 }}>纪元晋升</div>
          <h2 style={{ margin: '2px 0', fontSize: 19, color: '#fde68a' }}>踏入 T{era} 纪元 · 三选一强化</h2>
        </div>
        <div className="list-grid">
          {choices.map((card) => {
            const meta = RUNE_RARITY_META[card.rarity];
            return (
              <button
                key={card.id}
                className="row-card"
                style={{ borderColor: meta.border, background: meta.bg, textAlign: 'left' }}
                onClick={() => onPick(card.id)}
              >
                <div className="row-card-head">
                  <strong style={{ color: meta.color, fontSize: 14 }}>{card.name}</strong>
                  <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 4, border: `1px solid ${meta.border}`, color: meta.color }}>
                    {meta.label} · {card.tag}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: '#f1f5f9' }}>{card.description}</div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
