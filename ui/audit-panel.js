import { byId } from './dom.js';

const statusColor = { pass: '#8cdbbf', fail: '#e08384', indeterminate: '#8fa6bd' };
const statusName = { pass: '达标', fail: '超差', indeterminate: '不能判定' };

export function auditPanel(handlers) {
  const canvas = byId('audit-chart');
  const jump = byId('audit-jump');
  let current;

  function frameAt(clientX) {
    const bounds = canvas.getBoundingClientRect();
    return Math.max(0, Math.min(current.rows.length - 1,
      Math.floor((clientX - bounds.left) / bounds.width * current.rows.length)));
  }

  function draw(selected) {
    const { width, height } = canvas;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    const column = width / current.rows.length;
    current.rows.forEach((row, i) => {
      ctx.fillStyle = statusColor[row.status];
      ctx.fillRect(i * column, 8, Math.max(1, column - 1), height - 16);
    });
    ctx.strokeStyle = '#fff';
    ctx.strokeRect(selected * column, 4, column, height - 8);
  }

  function detail(row, rate) {
    const span = `${(row.start / rate).toFixed(3)}–${(row.end / rate).toFixed(3)} 秒`;
    const freq = row.measuredFrequency === null ? '无实测频率'
      : `实测 ${row.measuredFrequency.toFixed(2)} Hz（偏离 ${(row.deviation * 100).toFixed(2)}%，周期 ${row.periods}/${row.target}）`;
    const evidence = row.evidence;
    const rawSpan = `原始导频样帧 ${evidence.inputStart.toFixed(0)}–${evidence.inputEnd.toFixed(0)}`
      + `（${(evidence.inputStart / rate).toFixed(3)}–${(evidence.inputEnd / rate).toFixed(3)} 秒）`;
    const edges = evidence.count === 0 ? '该范围未检出上升过零，判定为原始掉线。'
      : `检出 ${evidence.count} 个上升过零，首个样帧 ${evidence.first.toFixed(1)}，末个样帧 ${evidence.last.toFixed(1)}。`;
    return `区间 ${row.index} · ${span} · ${statusName[row.status]}｜${freq}\n${row.reason}\n回查原始导频：${rawSpan}；${edges}`;
  }

  function select(index) {
    const row = current.rows[index];
    draw(index);
    jump.value = String(index);
    byId('audit-detail').textContent = detail(row, current.rate);
    byId('audit-replay').disabled = false;
    handlers.onSelect(row);
  }

  canvas.onclick = event => select(frameAt(event.clientX));
  jump.onchange = () => select(Number(jump.value));
  byId('audit-replay').onclick = () => handlers.onReplay(current.rows[Number(jump.value)]);

  return {
    render(audit, rate) {
      current = { rows: audit.rows, rate };
      const { summary } = audit;
      byId('audit-summary').textContent =
        `标称 ${summary.nominalFrequency} Hz，容差 ±${(summary.tolerance * 100).toFixed(1)}% · `
        + `共 ${summary.windows} 窗：达标 ${summary.pass} · 超差 ${summary.fail} · 不能判定 ${summary.indeterminate}`;
      jump.replaceChildren(...audit.rows.map((row, i) => {
        const option = document.createElement('option');
        option.value = String(i);
        option.textContent = `区间 ${i} · ${statusName[row.status]}`;
        if (row.status === 'fail') option.textContent += `（${(row.deviation * 100).toFixed(2)}%）`;
        return option;
      }));
      const firstFail = audit.rows.findIndex(row => row.status === 'fail');
      const initial = firstFail >= 0 ? firstFail : 0;
      byId('audit-replay').disabled = false;
      select(initial);
    },
  };
}
