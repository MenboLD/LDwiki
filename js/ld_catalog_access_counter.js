export function initializeAccessCounter(config = {}) {
  const projectUrl = String(config.projectUrl || '').trim().replace(/\/$/, '');
  const anonKey = String(config.anonKey || '').trim();
  const isConfigured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(projectUrl) && anonKey.length > 20;
  const rpc = async (functionName) => {
    if (!isConfigured) throw new Error('Supabase設定が未入力です。ld_access_config.jsにProject URLとanon keyを設定してください。');
    const response = await fetch(`${projectUrl}/rest/v1/rpc/${functionName}`, {
      method: 'POST',
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' },
      body: '{}',
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`アクセス数の取得に失敗しました（HTTP ${response.status}）。SupabaseのSQL設定と接続値を確認してください。`);
    return response.json();
  };

  window.ldAccessReady = isConfigured
    ? rpc('ld_record_site_access').catch((error) => { console.warn('[Lucky Defense] access count was not recorded:', error); return null; })
    : Promise.resolve(null);
  window.ldAccessStats = async () => {
    if (!isConfigured) return console.warn('アクセスカウンター未設定です。ld_access_config.jsにSupabaseのProject URLとanon keyを設定してください。');
    await window.ldAccessReady;
    const count = Number(await rpc('ld_get_site_access_count'));
    console.info(`ラッキー傭兵団 データベース 累計アクセス数: ${count.toLocaleString('ja-JP')} 回`);
    return count;
  };
}
