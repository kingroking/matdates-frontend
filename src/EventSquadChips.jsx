import React from 'react';

export function EventSquadChips({ competitors, onSelectGym }) {
  const counts = {};
  (competitors || []).forEach(c => {
    const g = (c.Academy || '').trim();
    if (g.length > 2 && !/^(independent|unassigned|one submission)/i.test(g)) {
      counts[g] = (counts[g] || 0) + 1;
    }
  });
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
  if (!top.length) return null;
  return (
    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px', alignItems: 'center' }}>
      <span style={{ color: '#888', fontSize: '0.8rem', fontWeight: 'bold' }}>Largest Event Squads:</span>
      {top.map(([g, n]) => (
        <button
          key={g}
          onClick={() => onSelectGym(g)}
          style={{ backgroundColor: '#1f1f1f', color: '#cbd5e1', border: '1px solid #334155', borderRadius: '999px', padding: '4px 10px', fontSize: '0.76rem', cursor: 'pointer' }}
        >
          {g} ({n})
        </button>
      ))}
    </div>
  );
}
