const AVATAR_DIR = 'shared/accounts/avatars/';
export const AVATARS = [
  { id: 'pilot', label: 'Pilot' },
  { id: 'bot', label: 'Bot' },
  { id: 'invader', label: 'Invader' },
  { id: 'phoenix', label: 'Phönix' },
  { id: 'phantom', label: 'Phantom' },
  { id: 'nova', label: 'Nova' }
].map(avatar => ({
  ...avatar,
  value: AVATAR_DIR + avatar.id + '.png',
  src: new URL('./avatars/' + avatar.id + '.png', import.meta.url).href
}));

export const DEFAULT_AVATAR = AVATARS[0];
export const isUsername = value => /^[A-Za-z0-9_]{3,20}$/.test(value);
export const avatarFor = value => AVATARS.find(avatar => avatar.value === value) ?? DEFAULT_AVATAR;

const PROFILE_FIELDS = 'id,username,avatar_url';

async function result(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export function accountProfiles(client) {
  return {
    load: userId => result(client.from('profiles').select(PROFILE_FIELDS).eq('id', userId).maybeSingle()),
    save: (userId, { username, avatar }, exists) => {
      const avatarUrl = AVATARS.find(item => item.id === avatar)?.value;
      if (!userId || !isUsername(username) || !avatarUrl) throw { code: 'account_profile_invalid' };
      const values = { username, avatar_url: avatarUrl };
      const table = client.from('profiles');
      // An insert cannot overwrite a profile completed in another tab.
      const query = exists ? table.update(values).eq('id', userId) : table.insert({ id: userId, ...values });
      return result(query.select(PROFILE_FIELDS).single());
    }
  };
}
