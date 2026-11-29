export const GAMES = Object.freeze({
  'space-shooter': 'Galaxy Attack',
  'cell-wars': 'Cell Wars',
  'neon-frontier': 'Neon Frontier',
  snake: 'Neon Snake',
  'terra-ascend': 'Terra Ascend'
});

export function socialApi(client) {
  async function call(name, args) {
    const { data, error } = await client.rpc('arcade_social_' + name, args);
    if (error) throw error;
    if (data?.code && data.code !== 'ok') throw { code: data.code };
    return data;
  }

  return {
    snapshot: () => call('snapshot'),
    search: username => call('search', { p_username: username }),
    change: (action, person) => call('change', {
      p_action: action, p_target: person.id, p_username: person.username
    }),
    savePrivacy: privacy => call('privacy', {
      p_discoverable: privacy.discoverable,
      p_visibility: privacy.visibility,
      p_share_game: privacy.share_game
    }),
    heartbeat: (tab, game) => call('heartbeat', { p_tab: tab, p_game: game }),
    leave: (tab, allTabs) => call('leave', { p_tab: tab, p_all_tabs: allTabs })
  };
}
