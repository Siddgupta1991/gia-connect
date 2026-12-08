// End-to-end check of the live backend with the demo accounts.
// Run: node scripts/smoke-online.mjs   (only against a demo project)
// It raises and resolves one complaint at "Smoke test lane". Remove those rows afterwards in the SQL editor:
//   delete from complaints where location = 'Smoke test lane';
import { createClient } from '@supabase/supabase-js';

const URL = process.env.SUPABASE_URL ?? 'https://ejehwmzmhbckasuwlgvo.supabase.co';
const KEY = process.env.SUPABASE_KEY ?? 'sb_publishable_83g9ZIS4xayvQxht9CP9yQ_0u_FaAfr';
const email = (u) => `${u}@users.gia-connect.app`;
let failures = 0;
const ok = (cond, label) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`);
  if (!cond) failures++;
};

async function as(username, password) {
  const c = createClient(URL, KEY, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email: email(username), password });
  if (error) throw new Error(`${username}: ${error.message}`);
  const call = async (action, payload = {}) => {
    const { data, error } = await c.functions.invoke('api', { body: { action, payload } });
    if (error) {
      const body = await error.context?.json?.().catch(() => ({}));
      return { error: body?.error ?? error.message };
    }
    return { data: data.data };
  };
  return { c, call };
}

const admin = await as('admin', 'Admin@123');
const member = await as('member', 'Member@123');
const moderator = await as('moderator', 'Moderator@123');
const member2 = await as('member2', 'Member@123');

const bad = createClient(URL, KEY, { auth: { persistSession: false } });
ok(!!(await bad.auth.signInWithPassword({ email: email('admin'), password: 'wrong' })).error, 'wrong password is refused');

const all = (await admin.c.from('complaints').select('number')).data;
ok(all.length >= 6, `admin sees every complaint (${all.length})`);
// Each person must see exactly the complaints they raised, joined or were added to.
const everything = (await admin.c.from('complaints').select('number,created_by,participant_ids,joined_by_ids')).data;
async function seesExactlyTheirs(who, label) {
  const id = (await who.c.auth.getUser()).data.user.id;
  const expected = everything
    .filter((c) => c.created_by === id || c.participant_ids.includes(id) || c.joined_by_ids.includes(id))
    .map((c) => c.number)
    .sort((a, b) => a - b);
  const got = (await who.c.from('complaints').select('number')).data.map((r) => r.number).sort((a, b) => a - b);
  ok(got.length > 0 && JSON.stringify(got) === JSON.stringify(expected) && got.length < everything.length, `${label} sees only their complaints ${JSON.stringify(got)}`);
}
await seesExactlyTheirs(member, 'member');
await seesExactlyTheirs(moderator, 'moderator');
await seesExactlyTheirs(member2, 'member2');
ok(!(await member2.c.from('complaints').select('number')).data.some((r) => r.number === 101), 'member2 cannot see #101');

const c102 = (await admin.c.from('complaints').select('id').eq('number', 102)).data[0].id;
const leak = (await member.c.from('messages').select('id').eq('complaint_id', c102)).data;
ok(leak.length === 0, 'member cannot read chat of a complaint they are not in');
const direct = await member.c.from('complaints').update({ status: 'resolved' }).eq('id', c102).select();
ok((direct.data ?? []).length === 0, 'direct table writes are blocked');
const notes = (await member.c.from('notifications').select('to_user_id')).data;
const meId = (await member.c.auth.getUser()).data.user.id;
ok(notes.length > 0 && notes.every((n) => n.to_user_id === meId), 'member reads only own alerts');

// Raise a complaint with a photo.
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (ch) => ch.charCodeAt(0));
const path = `uploads/${meId}/smoke-${Date.now()}.png`;
const up = await member.c.storage.from('media').upload(path, png, { contentType: 'image/png' });
ok(!up.error, `member uploads a photo ${up.error?.message ?? ''}`);
const other = await member.c.storage.from('media').upload(`uploads/${(await admin.c.auth.getUser()).data.user.id}/x.png`, png, { contentType: 'image/png' });
ok(!!other.error, "member cannot upload into someone else's folder");
const badGeo = await member.call('createComplaint', {
  input: { category: 'other', subCategory: 'General issue', location: 'Smoke test lane', description: 'Automated end to end check', attachments: [], geo: { lat: 123, lng: 77, accuracyM: null } },
});
ok(/GPS/.test(badGeo.error ?? ''), 'an impossible GPS point is refused');
const geo = { lat: 23.2541, lng: 77.4512, accuracyM: 9 };
const created = await member.call('createComplaint', {
  input: { category: 'other', subCategory: 'General issue', location: 'Smoke test lane', description: 'Automated end to end check', attachments: [{ kind: 'image', uri: path, width: 1, height: 1, durationMs: null }], geo },
});
ok(created.data?.number >= 107, `complaint raised as #${created.data?.number} ${created.error ?? ''}`);
const cid = created.data.id;
const stored = (await admin.c.from('complaints').select('geo').eq('id', cid)).data[0]?.geo;
ok(JSON.stringify(stored) === JSON.stringify(geo), 'GPS point is stored and readable by the admin');
const similar = await member2.call('findSimilar', { category: 'other', location: 'Smoke test lane' });
ok(similar.data?.length >= 1 && similar.data.every((c) => c.geo === null), 'similar reports do not reveal the GPS point');
const stolen = await member.call('sendMessage', { complaintId: cid, text: '', attachments: [{ kind: 'image', uri: 'uploads/someone/else.png', width: 1, height: 1, durationMs: null }] });
ok(/could not be found/.test(stolen.error ?? ''), 'attaching files from another folder is refused');

const adminSees = await admin.c.storage.from('media').createSignedUrl(path, 60);
ok(!!adminSees.data?.signedUrl, 'admin can open the photo');
const member2Sees = await member2.c.storage.from('media').createSignedUrl(path, 60);
ok(!member2Sees.data?.signedUrl, 'an unrelated member cannot open the photo');
const adminAlert = (await admin.c.from('notifications').select('title').eq('complaint_id', cid)).data;
ok(adminAlert.length === 1, 'admin got a new complaint alert');

// Work it through the lifecycle.
const forbid = await moderator.call('changeStatus', { complaintId: cid, to: 'in_progress' });
ok(/not found/i.test(forbid.error ?? ''), 'moderator not on the complaint is refused');
const modId = (await moderator.c.auth.getUser()).data.user.id;
ok(!(await admin.call('addPeople', { complaintId: cid, userIds: [modId] })).error, 'admin adds the moderator');
ok(!(await moderator.call('changeStatus', { complaintId: cid, to: 'in_progress' })).error, 'moderator starts work');
const chatPath = `uploads/${modId}/fix-${Date.now()}.png`;
await moderator.c.storage.from('media').upload(chatPath, png, { contentType: 'image/png' });
ok(!(await moderator.call('sendMessage', { complaintId: cid, text: 'Fixed, see photo', attachments: [{ kind: 'image', uri: chatPath, width: 1, height: 1, durationMs: null }] })).error, 'moderator sends a photo in chat');
ok(!(await moderator.call('changeStatus', { complaintId: cid, to: 'fixed' })).error, 'moderator marks fixed');
const msgsBefore = (await member.c.from('messages').select('id').eq('complaint_id', cid)).data.length;
ok(!(await member.call('resolveComplaint', { complaintId: cid })).error, 'member confirms the fix');
const msgsAfter = (await admin.c.from('messages').select('id').eq('complaint_id', cid)).data.length;
ok(msgsBefore > 0 && msgsAfter === 0, `chat deleted on resolve (${msgsBefore} -> ${msgsAfter})`);
const chatFile = await admin.c.storage.from('media').list(`uploads/${modId}`);
ok(!(chatFile.data ?? []).some((f) => chatPath.endsWith(f.name)), 'chat photo file deleted on resolve');
const kept = await admin.c.storage.from('media').createSignedUrl(path, 60);
ok(!!kept.data?.signedUrl, 'photo from raising the complaint is kept');

// Roles and broadcasts.
ok(/Only the admin/.test((await member.call('sendBroadcast', { input: { title: 'x', body: 'y', audience: 'everyone' } })).error ?? ''), 'member cannot broadcast');
const n = await admin.call('countRecipients', { input: { title: 't', body: 'b', audience: 'members' } });
ok(n.data >= 4, `admin counts member recipients (${n.data})`);

await member.c.storage.from('media').remove([path]);

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
