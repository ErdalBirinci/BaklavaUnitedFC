import { describe, expect, it } from 'vitest';
import {
  OFFICIAL_RULE,
  SQUAD_SIZE,
  calculatePlayerPoints,
  competitionRanks,
  roundPoints,
  suggestSquadPlayers,
  validateMatchStats,
  validateSquadSelection,
  winningSide,
} from '@/lib/fantasy';

describe('resmi puanlama', () => {
  it('kazanan takımda oynayan oyuncuya +4 galibiyet bonusu verir', () => {
    const result = calculatePlayerPoints({ participated: true, onWinningTeam: true, goals: 0, assists: 0, isCaptain: false });
    expect(result.winningBonusPoints).toBe(4);
    expect(result.basePoints).toBe(4);
    expect(result.finalPoints).toBe(4);
  });

  it('gol başına +3, asist başına +2 puan verir', () => {
    const result = calculatePlayerPoints({ participated: true, onWinningTeam: false, goals: 2, assists: 3, isCaptain: false });
    expect(result.winningBonusPoints).toBe(0);
    expect(result.goalPoints).toBe(6);
    expect(result.assistPoints).toBe(6);
    expect(result.basePoints).toBe(12);
    expect(result.finalPoints).toBe(12);
  });

  it('örnek senaryo: kaptan galibiyet + 2 gol + 1 asist = 18 puan', () => {
    const result = calculatePlayerPoints({ participated: true, onWinningTeam: true, goals: 2, assists: 1, isCaptain: true });
    expect(result.winningBonusPoints).toBe(4);
    expect(result.goalPoints).toBe(6);
    expect(result.assistPoints).toBe(2);
    expect(result.basePoints).toBe(12);
    expect(result.captainMultiplier).toBe(1.5);
    expect(result.finalPoints).toBe(18);
  });

  it('kaptan olmayan oyuncuya 1.0 çarpanı uygular', () => {
    const result = calculatePlayerPoints({ participated: true, onWinningTeam: true, goals: 1, assists: 1, isCaptain: false });
    expect(result.basePoints).toBe(9);
    expect(result.captainMultiplier).toBe(1);
    expect(result.finalPoints).toBe(9);
  });

  it('kesirli puanları (kaptan 1.5x) doğru hesaplar', () => {
    const result = calculatePlayerPoints({ participated: true, onWinningTeam: false, goals: 1, assists: 0, isCaptain: true });
    expect(result.basePoints).toBe(3);
    expect(result.finalPoints).toBe(4.5);
    const assistCaptain = calculatePlayerPoints({ participated: true, onWinningTeam: true, goals: 0, assists: 1, isCaptain: true });
    expect(assistCaptain.basePoints).toBe(6);
    expect(assistCaptain.finalPoints).toBe(9);
    const odd = calculatePlayerPoints({ participated: true, onWinningTeam: false, goals: 0, assists: 1, isCaptain: true });
    expect(odd.finalPoints).toBe(3);
  });

  it('kaybeden takımdaki oyuncu gol ve asist puanı alır, galibiyet bonusu almaz', () => {
    const result = calculatePlayerPoints({ participated: true, onWinningTeam: false, goals: 2, assists: 1, isCaptain: false });
    expect(result.winningBonusPoints).toBe(0);
    expect(result.basePoints).toBe(8);
  });

  it('beraberlikte galibiyet bonusu uygulanmaz (onWinningTeam false)', () => {
    expect(winningSide(2, 2)).toBeNull();
    const result = calculatePlayerPoints({ participated: true, onWinningTeam: false, goals: 1, assists: 1, isCaptain: true });
    expect(result.winningBonusPoints).toBe(0);
    expect(result.finalPoints).toBe(7.5);
  });

  it('oynamayan oyuncu, bonus veya istatistik verilse bile 0 puan alır', () => {
    const result = calculatePlayerPoints({ participated: false, onWinningTeam: true, goals: 3, assists: 2, isCaptain: true });
    expect(result.participated).toBe(false);
    expect(result.onWinningTeam).toBe(false);
    expect(result.goals).toBe(0);
    expect(result.assists).toBe(0);
    expect(result.winningBonusPoints).toBe(0);
    expect(result.basePoints).toBe(0);
    expect(result.finalPoints).toBe(0);
  });

  it('resmi kural sabitleri ürün gereksinimleriyle aynıdır', () => {
    expect(OFFICIAL_RULE).toEqual({ winning_team_bonus: 4, goal_points: 3, assist_points: 2, captain_multiplier: 1.5 });
    expect(SQUAD_SIZE).toBe(7);
  });

  it('puan yuvarlamada kayan nokta hatasını önler', () => {
    expect(roundPoints(0.1 + 0.2)).toBe(0.3);
    expect(roundPoints(4.5)).toBe(4.5);
    expect(roundPoints(10.05)).toBe(10.05);
  });
});

describe('kadro seçimi doğrulama', () => {
  const seven = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'];

  it('tam 7 oyuncu ve 1 kaptan ile geçerlidir', () => {
    const result = validateSquadSelection({ playerIds: seven, captainId: 'p3', submit: true });
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('eksik kadro gönderilemez', () => {
    const result = validateSquadSelection({ playerIds: seven.slice(0, 6), captainId: 'p1', submit: true });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('tam 7 futbolcu');
  });

  it('7 oyuncudan fazlası seçilemez', () => {
    const result = validateSquadSelection({ playerIds: [...seven, 'p8'], captainId: 'p1', submit: true });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('en fazla 7');
  });

  it('aynı futbolcu kadroda iki kez seçilemez', () => {
    const result = validateSquadSelection({ playerIds: [...seven.slice(0, 6), 'p1'], captainId: 'p1', submit: true });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('birden fazla');
  });

  it('kaptan seçilmeden gönderilemez', () => {
    const result = validateSquadSelection({ playerIds: seven, captainId: null, submit: true });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('kaptan');
  });

  it('kaptan kadrodaki bir futbolcu olmalıdır', () => {
    const result = validateSquadSelection({ playerIds: seven, captainId: 'p8', submit: true });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('Kaptan kadrodaki');
  });

  it('taslak kayıtta eksik kadro ve kaptansız kayıt doğrulanabilir (submit=false)', () => {
    const result = validateSquadSelection({ playerIds: ['p1', 'p2'], captainId: null, submit: false });
    expect(result.valid).toBe(true);
  });

  it('ligde aktif olmayan futbolcu reddedilir', () => {
    const result = validateSquadSelection({ playerIds: seven, captainId: 'p1', submit: true, validPlayerIds: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'] });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('aktif değil');
  });
});

describe('maç istatistiği doğrulama', () => {
  const baseEntry = { playerId: 'p1', teamSide: 'A' as const, played: true, goals: 2, assists: 1 };
  const entryB = { playerId: 'p2', teamSide: 'B' as const, played: true, goals: 1, assists: 0 };

  it('gol toplamları skorla uyuşan istatistikleri kabul eder', () => {
    const result = validateMatchStats({ scoreA: 2, scoreB: 1, entries: [baseEntry, entryB] });
    expect(result.valid).toBe(true);
  });

  it('gol toplamı skorla uyuşmazsa reddeder', () => {
    const result = validateMatchStats({ scoreA: 3, scoreB: 1, entries: [baseEntry, entryB] });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('Takım A');
  });

  it('asist toplamı gol sayısından fazla olamaz', () => {
    const result = validateMatchStats({
      scoreA: 1,
      scoreB: 0,
      entries: [{ playerId: 'p1', teamSide: 'A', played: true, goals: 1, assists: 2 }],
    });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('asist toplamı');
  });

  it('oynamayan oyuncuya gol/asist girilemez', () => {
    const result = validateMatchStats({
      scoreA: 1,
      scoreB: 0,
      entries: [{ playerId: 'p1', teamSide: 'A', played: false, goals: 1, assists: 0 }],
    });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('Oynamayan');
  });

  it('ayrı skorlar 0-99 aralığında tam sayı olmalıdır', () => {
    expect(validateMatchStats({ scoreA: -1, scoreB: 0, entries: [] }).valid).toBe(false);
    expect(validateMatchStats({ scoreA: 100, scoreB: 0, entries: [] }).valid).toBe(false);
    expect(validateMatchStats({ scoreA: 1.5, scoreB: 0, entries: [] }).valid).toBe(false);
  });

  it('aynı oyuncu için yinelenen satırı reddeder', () => {
    const result = validateMatchStats({ scoreA: 2, scoreB: 0, entries: [baseEntry, { ...baseEntry, goals: 0, assists: 0 }] });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('birden fazla');
  });

  it('0-0 beraberlik geçerli istatistiktir', () => {
    const result = validateMatchStats({
      scoreA: 0,
      scoreB: 0,
      entries: [{ playerId: 'p1', teamSide: 'A', played: true, goals: 0, assists: 0 }],
    });
    expect(result.valid).toBe(true);
  });
});

describe('sıralama (paylaşımlı sıra)', () => {
  it('eşit puanları aynı sıraya koyar: 100, 90, 90, 80 -> 1, 2, 2, 4', () => {
    const ranked = competitionRanks([
      { id: 'a', score: 100 },
      { id: 'b', score: 90 },
      { id: 'c', score: 90 },
      { id: 'd', score: 80 },
    ]);
    expect(ranked.map((entry) => `${entry.id}:${entry.rank}`)).toEqual(['a:1', 'b:2', 'c:2', 'd:4']);
  });

  it('tüm puanlar eşitse hepsi 1. sırayı paylaşır', () => {
    const ranked = competitionRanks([
      { id: 'a', score: 12.5 },
      { id: 'b', score: 12.5 },
      { id: 'c', score: 12.5 },
    ]);
    expect(ranked.map((entry) => entry.rank)).toEqual([1, 1, 1]);
  });

  it('kesirli puanlarda eşitlik doğru değerlendirilir', () => {
    const ranked = competitionRanks([
      { id: 'a', score: 18 },
      { id: 'b', score: 16.5 },
      { id: 'c', score: 16.5 },
      { id: 'd', score: 15 },
    ]);
    expect(ranked.map((entry) => entry.rank)).toEqual([1, 2, 2, 4]);
  });

  it('sıralamayı puanlara göre azalan düzende döndürür', () => {
    const ranked = competitionRanks([
      { id: 'a', score: 5 },
      { id: 'b', score: 20 },
      { id: 'c', score: 11 },
    ]);
    expect(ranked.map((entry) => entry.id)).toEqual(['b', 'c', 'a']);
  });
});

describe('kadro önerisi', () => {
  const pool = [
    { id: 'gk1', position: 'GK' as const },
    { id: 'gk2', position: 'GK' as const },
    { id: 'def1', position: 'DEF' as const },
    { id: 'def2', position: 'DEF' as const },
    { id: 'def3', position: 'DEF' as const },
    { id: 'mid1', position: 'MID' as const },
    { id: 'mid2', position: 'MID' as const },
    { id: 'fwd1', position: 'FWD' as const },
    { id: 'fwd2', position: 'FWD' as const },
    { id: 'fwd3', position: 'FWD' as const },
  ];
  const scores = { gk1: 4, gk2: 8, def1: 5, def2: 7, def3: 9, mid1: 6, mid2: 10, fwd1: 3, fwd2: 11, fwd3: 12 };

  it('boş kadro için dengeli 1-2-2-2 dizilişi önerir ve seçili oyuncuları tekrar önermez', () => {
    const suggestions = suggestSquadPlayers(pool, ['fwd3'], scores);
    expect(suggestions).toHaveLength(6);
    expect(suggestions.map((player) => player.position).sort()).toEqual(['DEF', 'DEF', 'FWD', 'GK', 'MID', 'MID']);
    expect(suggestions.some((player) => player.id === 'fwd3')).toBe(false);
    expect(suggestions.find((player) => player.position === 'GK')?.id).toBe('gk2');
  });

  it('seçilen oyuncu sayısı 7 ise öneri döndürmez', () => {
    expect(suggestSquadPlayers(pool, pool.slice(0, 7).map((player) => player.id), scores)).toEqual([]);
  });

  it('eksik kontenjanı en yüksek puanlı oyuncularla tamamlar', () => {
    const suggestions = suggestSquadPlayers(pool, ['gk1', 'gk2', 'def1', 'def2', 'def3', 'mid1'], scores);
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].id).toBe('fwd3');
  });
});
