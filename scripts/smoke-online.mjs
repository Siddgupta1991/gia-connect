// End-to-end check of the live backend with the demo accounts.
// Run: node scripts/smoke-online.mjs   (only against a demo project)
// It raises and resolves one complaint at "Smoke test lane" and signs up, approves and deletes one test account
// (smoke-<time>@users.gia-connect.app). Remove the leftovers afterwards in the SQL editor:
//   delete from complaints where location = 'Smoke test lane';
//   delete from profiles where name = 'Deleted member' and id not in (select id from auth.users);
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
  const { error } = await c.auth.signInWithPassword({ email: username.includes('@') ? username : email(username), password });
  if (error) throw new Error(`${username}: ${error.message}`);
  return withCall(c);
}
function withCall(c) {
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

// Raise a complaint with a photo. Uploads only work through links the server hands out.
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (ch) => ch.charCodeAt(0));
async function upload(who, kind, mime = 'image/png') {
  const t = await who.call('uploadUrls', { files: [{ kind, mime }] });
  if (t.error) return { error: t.error };
  const res = await fetch(t.data[0].url, { method: 'PUT', headers: t.data[0].headers, body: png });
  return res.ok ? { path: t.data[0].path } : { error: `upload ${res.status}` };
}
const up = await upload(member, 'media');
const path = up.path;
ok(!!path && path.startsWith(`uploads/${meId}/`), `member uploads a photo ${up.error ?? ''}`);
const other = await member.c.storage.from('media').upload(`uploads/${meId}/direct.png`, png, { contentType: 'image/png' });
ok(!!other.error, 'direct uploads without a server link are blocked');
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

const adminSees = await admin.call('mediaUrls', { paths: [path] });
ok(!!adminSees.data?.[path], 'admin can open the photo');
const member2Sees = await member2.call('mediaUrls', { paths: [path] });
ok(!member2Sees.data?.[path], 'an unrelated member cannot open the photo');
const adminAlert = (await admin.c.from('notifications').select('title').eq('complaint_id', cid)).data;
ok(adminAlert.length === 1, 'admin got a new complaint alert');

// Work it through the lifecycle.
const forbid = await moderator.call('changeStatus', { complaintId: cid, to: 'in_progress' });
ok(/not found/i.test(forbid.error ?? ''), 'moderator not on the complaint is refused');
const modId = (await moderator.c.auth.getUser()).data.user.id;
ok(!(await admin.call('addPeople', { complaintId: cid, userIds: [modId] })).error, 'admin adds the moderator');
// Admin removes someone from a complaint.
const m2Id = (await member2.c.auth.getUser()).data.user.id;
ok(!(await admin.call('addPeople', { complaintId: cid, userIds: [m2Id] })).error, 'admin adds member2');
ok((await member2.c.from('complaints').select('id').eq('id', cid)).data.length === 1, 'member2 now sees the complaint');
ok(/Only the admin/.test((await moderator.call('removePerson', { complaintId: cid, userId: m2Id })).error ?? ''), 'sub-admin cannot remove people');
ok(/cannot be removed/.test((await admin.call('removePerson', { complaintId: cid, userId: meId })).error ?? ''), 'the complainant cannot be removed');
ok(!(await admin.call('removePerson', { complaintId: cid, userId: m2Id })).error, 'admin removes member2');
ok((await member2.c.from('complaints').select('id').eq('id', cid)).data.length === 0, 'member2 no longer sees the complaint');
ok(!(await moderator.call('changeStatus', { complaintId: cid, to: 'in_progress' })).error, 'moderator starts work');
const chatPath = (await upload(moderator, 'media')).path;
ok(!(await moderator.call('sendMessage', { complaintId: cid, text: 'Fixed, see photo', attachments: [{ kind: 'image', uri: chatPath, width: 1, height: 1, durationMs: null }] })).error, 'moderator sends a photo in chat');
const voice = await upload(moderator, 'media', 'audio/mp4');
ok(!voice.error && voice.path.endsWith('.m4a'), `voice note uploads (${voice.error ?? voice.path})`);
ok(!(await moderator.call('sendMessage', { complaintId: cid, text: '', attachments: [{ kind: 'audio', uri: voice.path, width: 0, height: 0, durationMs: 4000 }] })).error, 'moderator sends a voice note');
const voiceAlert = (await member.c.from('notifications').select('body').eq('complaint_id', cid).order('created_at', { ascending: false }).limit(1)).data[0]?.body ?? '';
ok(/Sent a voice note/.test(voiceAlert) && /\(Patel Engineering\)/.test(voiceAlert), `voice note alert names the company (${voiceAlert})`);
ok(!(await moderator.call('changeStatus', { complaintId: cid, to: 'fixed' })).error, 'moderator marks fixed');
const msgsBefore = (await member.c.from('messages').select('id').eq('complaint_id', cid)).data.length;
ok(!(await member.call('resolveComplaint', { complaintId: cid })).error, 'member confirms the fix');
const msgsAfter = (await admin.c.from('messages').select('id').eq('complaint_id', cid)).data.length;
ok(msgsBefore > 0 && msgsAfter === 0, `chat deleted on resolve (${msgsBefore} -> ${msgsAfter})`);
const chatFile = await admin.c.storage.from('media').list(`uploads/${modId}`);
ok(!(chatFile.data ?? []).some((f) => chatPath.endsWith(f.name)), 'chat photo file deleted on resolve');
const kept = await admin.call('mediaUrls', { paths: [path] });
ok(!!kept.data?.[path], 'photo from raising the complaint is kept');

// Roles and broadcasts.
ok(/Only the admin/.test((await member.call('sendBroadcast', { input: { title: 'x', body: 'y', audience: 'everyone' } })).error ?? ''), 'member cannot broadcast');
const n = await admin.call('countRecipients', { input: { title: 't', body: 'b', audience: 'members' } });
ok(n.data >= 4, `admin counts member recipients (${n.data})`);

// ----- Accounts: sign up, approval, contact details, temporary password, deletion -----
const stamp = Date.now().toString().slice(-8);
const newEmail = `smoke-${stamp}@users.gia-connect.app`;
const signup = {
  name: 'Smoke Tester',
  email: newEmail,
  password: 'Smoke12345',
  mobile: `97${stamp}`,
  industryName: 'Smoke Test Works',
  designation: 'manager',
  membershipNo: `SMOKE-${stamp}`,
  plotNo: '99',
  address: 'Smoke test lane, Govindpura, Bhopal',
  consent: true,
};
const anon = withCall(createClient(URL, KEY, { auth: { persistSession: false } }));
ok(/membership number/.test((await anon.call('register', { ...signup, email: `x${newEmail}`, mobile: `96${stamp}`, membershipNo: 'gia demo 1' })).error ?? ''), 'a used membership number is refused (ignoring case and spaces)');
ok(/mobile/.test((await anon.call('register', { ...signup, email: `y${newEmail}`, mobile: '+91 98000 00002' })).error ?? ''), 'a used mobile number is refused');
ok(/agree/.test((await anon.call('register', { ...signup, consent: false })).error ?? ''), 'sign up needs consent');
const reg = await anon.call('register', signup);
ok(reg.data?.status === 'pending', `new account waits for approval ${reg.error ?? ''}`);
const newbie = await as(newEmail, 'Smoke12345');
const newId = reg.data.id;
ok(/waiting for approval/.test((await newbie.call('createComplaint', { input: {} })).error ?? ''), 'a pending account cannot raise complaints');
ok((await newbie.c.from('complaints').select('id')).data.length === 0, 'a pending account sees no complaints');
ok(!(await member.c.from('profiles').select('id').eq('id', newId)).data.length, 'members do not see pending accounts');
ok(/photo/.test((await admin.call('approveMember', { userId: newId })).error ?? ''), 'approval needs a photo');
const avatar = await upload(newbie, 'avatar', 'image/jpeg');
ok(!!avatar.path, `pending account uploads a profile photo ${avatar.error ?? ''}`);
ok(!(await newbie.call('updateProfile', { changes: { photoUri: avatar.path } })).error, 'profile photo saved');
ok(!!(await admin.call('mediaUrls', { paths: [avatar.path] })).data?.[avatar.path], 'admin can see the photo');
ok(/Only the admin/.test((await member.call('approveMember', { userId: newId })).error ?? ''), 'a member cannot approve');
ok(!(await admin.call('approveMember', { userId: newId })).error, 'admin approves');
const history = (await admin.c.from('account_events').select('kind').eq('user_id', newId)).data.map((e) => e.kind);
ok(history.includes('registered') && history.includes('approved'), `history is kept (${history.join(', ')})`);
ok((await member.c.from('profiles').select('id').eq('id', newId)).data.length === 1, 'approved member is in the directory');
ok((await member.c.from('profile_private').select('id').eq('id', newId)).data.length === 0, 'a member cannot see contact details of someone they share no complaint with');
ok((await moderator.c.from('profile_private').select('mobile').eq('id', newId)).data[0]?.mobile === signup.mobile, 'a moderator sees contact details');
ok((await member.c.from('account_events').select('id')).data.length === 0, 'members cannot read account history');
ok((await newbie.call('updateProfile', { changes: { industryName: 'Smoke Renamed Works' } })).data?.waiting === true, 'company change waits for the admin');
ok((await member.c.from('profiles').select('industry_name').eq('id', newId)).data[0]?.industry_name === 'Smoke Test Works', 'old company shows until approved');
ok(!(await admin.call('decideProfileChange', { userId: newId, approve: true })).error, 'admin approves the company change');
const temp = await admin.call('resetMemberPassword', { userId: newId });
ok(/^[A-Z]{4}[2-9]{4}$/.test(temp.data ?? ''), 'admin gets a temporary password');
const refreshed = await newbie.c.auth.refreshSession();
ok(!!refreshed.error, 'the old session is signed out');
const again = await as(newEmail, temp.data);
ok((await again.c.from('profiles').select('must_change_password').eq('id', newId)).data[0]?.must_change_password === true, 'must choose a new password');
ok(!(await again.call('changePassword', { currentPassword: temp.data, newPassword: 'Smoke67890' })).error, 'new password saved');
const fresh = await as(newEmail, 'Smoke67890');
ok((await fresh.c.from('profiles').select('must_change_password').eq('id', newId)).data[0]?.must_change_password === false, 'no longer asked to change it');
ok(/only admin/.test((await admin.call('stepDown', { password: 'Admin@123' })).error ?? ''), 'the only admin cannot step down');
ok(/password is wrong/.test((await fresh.call('deleteAccount', { password: 'nope' })).error ?? ''), 'deleting needs the password');
ok(!(await fresh.call('deleteAccount', { password: 'Smoke67890' })).error, 'account deleted');
const gone = (await admin.c.from('profiles').select('name,status').eq('id', newId)).data[0];
ok(gone?.name === 'Deleted member' && gone.status === 'deleted', 'profile is anonymised');
ok((await admin.c.from('profile_private').select('id').eq('id', newId)).data.length === 0, 'contact details are deleted');
const relog = createClient(URL, KEY, { auth: { persistSession: false } });
ok(!!(await relog.auth.signInWithPassword({ email: newEmail, password: 'Smoke67890' })).error, 'cannot sign in after deletion');


// ----- Sub-admins created by the admin -----
const staffEmail = `smoke-staff-${stamp}@users.gia-connect.app`;
const staffInput = { name: 'Smoke Staff', email: staffEmail, mobile: `97${stamp}`, industryName: 'GIA Office', role: 'moderator' };
ok(/Only the admin/.test((await moderator.call('createStaff', { input: staffInput })).error ?? ''), 'sub-admin cannot create staff');
const made = await admin.call('createStaff', { input: staffInput });
ok(!made.error && made.data?.user.role === 'moderator' && /^[A-Z]{4}\d{4}$/.test(made.data?.password ?? ''), `admin creates a sub-admin (${made.error ?? 'ok'})`);
const made2 = await admin.call('createStaff', { input: { ...staffInput, email: `smoke-staff2-${stamp}@users.gia-connect.app`, mobile: `96${stamp}` } });
ok(!made2.error, `a second staff account without membership number is fine (${made2.error ?? 'ok'})`);
ok(/email already exists/.test((await admin.call('createStaff', { input: staffInput })).error ?? ''), 'duplicate staff email refused');
const staff = await as(staffEmail, made.data.password);
const staffMe = (await staff.c.from('profiles').select('role,must_change_password,status').eq('id', made.data.user.id)).data[0];
ok(staffMe?.role === 'moderator' && staffMe.must_change_password === true && staffMe.status === 'approved', 'sub-admin is active and must change the password');
ok((await staff.c.from('profile_private').select('mobile').eq('id', meId)).data.length === 1, 'sub-admin sees member contact details');
ok(!(await admin.call('setRole', { userId: made.data.user.id, role: 'member' })).error, 'admin removes the sub-admin role');
ok((await admin.c.from('profiles').select('role').eq('id', made.data.user.id)).data[0]?.role === 'member', 'now a member');
ok(!(await staff.call('deleteAccount', { password: made.data.password })).error, 'clean up staff account 1');
const staff2 = await as(`smoke-staff2-${stamp}@users.gia-connect.app`, made2.data.password);
ok(!(await staff2.call('deleteAccount', { password: made2.data.password })).error, 'clean up staff account 2');


console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
