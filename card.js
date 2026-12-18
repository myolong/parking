// 결과 카드: 주차장 그림 + 칭호 + 기록. 저장·공유용 PNG.
window.ResultCard = (function () {
  const CW = 600, CH = 800;
  function rr(c, x, y, w, h, r) {
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function car(c, x, y, w, h, color) {
    c.fillStyle = 'rgba(0,0,0,.3)'; rr(c, x + 4, y + 6, w, h, 18); c.fill();
    c.fillStyle = color; rr(c, x, y, w, h, 18); c.fill();
    c.fillStyle = '#26303b'; rr(c, x + 8, y + 22, w - 16, 26, 8); c.fill(); rr(c, x + 10, y + h - 34, w - 20, 20, 6); c.fill();
    c.fillStyle = 'rgba(255,255,255,.25)'; rr(c, x + 10, y + 54, w - 20, h - 96, 8); c.fill();
    c.fillStyle = '#fff7c2'; c.fillRect(x + 8, y + 2, 14, 6); c.fillRect(x + w - 22, y + 2, 14, 6);
  }

  function draw(cv, d) {
    cv.width = CW; cv.height = CH;
    const c = cv.getContext('2d');
    c.fillStyle = '#1d2128'; rr(c, 0, 0, CW, CH, 32); c.fill();
    // 주차장 바닥
    c.save(); rr(c, 24, 24, CW - 48, 360, 22); c.clip();
    c.fillStyle = '#6a7079'; c.fillRect(24, 24, CW - 48, 360);
    c.strokeStyle = '#fff'; c.lineWidth = 5;
    for (let k = 0; k <= 5; k++) { const x = 30 + k * 108; c.beginPath(); c.moveTo(x, 60); c.lineTo(x, 300); c.stroke(); }
    c.fillStyle = 'rgba(63,196,119,.45)'; c.fillRect(246, 60, 108, 240);
    const parked = ['#3b3f46', '#e8e8e6', '#7b1e22', '#9aa1aa', '#1f2a44'];
    for (let k = 0; k < 5; k++) if (k !== 2) car(c, 44 + k * 108, 82, 80, 190, parked[k]);
    car(c, 260, 86, 80, 190, d.color);
    c.fillStyle = '#4f7a66'; c.fillRect(24, 300, CW - 48, 84);
    c.fillStyle = '#fff'; c.font = '900 34px sans-serif'; c.textAlign = 'center';
    c.fillText('딸깍! 🅿️', CW / 2, 356);
    c.restore();

    c.fillStyle = '#ffcf3a'; c.font = '800 24px sans-serif'; c.textAlign = 'center';
    c.fillText('오늘의 주차 실력', CW / 2, 440);
    c.fillStyle = '#fff'; c.font = '900 52px sans-serif';
    c.fillText(d.title, CW / 2, 505);

    const rows = [
      ['내려간 층', '지하 ' + d.parked + '층'],
      ['한 번에 쏙', d.perfect + '번'],
      ['긁힘', d.scrapes + '번'],
      ['점수', d.score.toLocaleString('ko-KR') + '점'],
    ];
    c.font = '700 26px sans-serif';
    rows.forEach((r, i) => {
      const y = 568 + i * 44;
      c.fillStyle = '#aeb6c2'; c.textAlign = 'left'; c.fillText(r[0], 120, y);
      c.fillStyle = '#fff'; c.textAlign = 'right'; c.fillText(r[1], CW - 120, y);
    });
    c.fillStyle = '#ffcf3a'; c.font = '900 26px sans-serif'; c.textAlign = 'center';
    c.fillText('주차의 신', CW / 2, CH - 28);
  }

  function blob(cv) { return new Promise(res => cv.toBlob(res, 'image/png')); }
  async function save(cv, name) {
    const b = await blob(cv);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function share(cv, name, text) {
    try {
      const b = await blob(cv);
      const f = new File([b], name, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], text }); return true; }
      if (navigator.share) { await navigator.share({ text }); return true; }
    } catch (e) { if (e && e.name === 'AbortError') return false; }
    await save(cv, name);
    return false;
  }
  return { draw, save, share };
})();
