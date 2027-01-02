import dataset_isolation  # noqa: F401  keeps the run dataset out of the developer's store
import os
import json
import threading
import sys
from pathlib import Path
import subprocess
import tempfile
import shutil
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_flock as fcntl
# procps' ps, for the tests that read process state: MSYS2 installs it as /usr/bin/procps, beside
# Cygwin's own ps.
PS = '/usr/bin/procps' if os.path.exists('/usr/bin/procps') else '/bin/ps'
CLAUDE_SESSION = '5f0c2a8e-1d2b-4c3d-9e4f-0123456789ab'
CODEX_THREAD = '6a1b3c4d-5e6f-7081-92a3-b4c5d6e7f809'
# Interpolated below. A literal percent sign in the script has to be written %%.
FAKE = '''#!/usr/bin/env python3
import os, sys, pathlib, time
a=sys.argv[1:]
if '--help' in a:
 if os.environ.get('HELPS'):
  with open(os.environ['HELPS'], 'a') as f: f.write('help\\n')
 effort = ' --effort' if os.environ.get('CODEX_EFFORT') else ''   # codex exec has one from 0.180 on
 if 'resume' in a:   # codex exec resume --help: no -C, no -s
  print('-m --model -c --config --json -o --output-last-message --skip-git-repo-check --dangerously-bypass-approvals-and-sandbox' + effort); sys.exit()
 # --fast-mode is omitted: claude's help hides it, and preflight exempts that flag alone (#68).
 print('--resume -p --model --add-dir --effort --permission-mode --allowedTools --disallowed-tools --dangerously-skip-permissions -m -C -o -c -s --skip-git-repo-check --approve-for-me --base --uncommitted --dangerously-bypass-approvals-and-sandbox --dir --variant --auto --agent --print --print-timeout --mode --json --output-format --verbose --format --prompt-file --reasoning-effort --allow --deny --always-approve'.replace(' --effort', effort if 'exec' in a else ' --effort')); sys.exit()
p = (pathlib.Path(a[a.index('--prompt-file')+1]).read_text() if '--prompt-file' in a
     else sys.stdin.read() if '-p' in a or a[-1] == '-' else a[-1])
# Continuing a session (`--resume <id>`, `exec resume <id>`) is a reviewer call, unless it keeps
# the implementer's edit permission (claude's acceptEdits without the read-only tool ban).
eq = [x for x in a if x.startswith('--resume=')]
cont = (eq[0].split('=', 1)[1] if eq else a[a.index('--resume')+1] if '--resume' in a
        else a[a.index('--')+1] if 'resume' in a and '--' in a else a[a.index('resume')+1] if 'resume' in a else None)
qa = ('--disallowed-tools' in a or '--deny' in a or '-s' in a or 'sandbox_mode="read-only"' in a or 'review' in a
      or (cont is not None and '--permission-mode' not in a)
      or 'your own copy of this change' in p)   # a reviewer that may repair it (--review-fixes) has no read-only flag
name = 'a.txt' if 'TASK_a' in p else ('b.txt' if 'TASK_b' in p else ('c.txt' if 'TASK_c' in p else ('d.txt' if 'TASK_d' in p else 'change.txt')))
# A shadow review (forge-shadow.py) is a review the run never reads; it gets its own role so
# it never shifts the primary reviewer's call numbers or counts.
role = ('shadow' if os.environ.get('FORGE_SHADOW') == '1' else 'qa') if qa else 'dwarf'
# SCENARIO is a JSON file keyed '<task>.<role>.<call number>' (task = file stem, so a.txt -> a);
# '*' matches any task or any call. Per-key counters live in their own files because
# decomposed tasks dispatch concurrently and must never share one. Two tasks can still
# share a key (both prompts name TASK_a), so the read-increment-write holds a lock: two
# calls reading the same count would replay one scenario twice. Unset, nothing here runs.
sc = {}
if os.environ.get('SCENARIO'):
 import json, fcntl
 sp = pathlib.Path(os.environ['SCENARIO']); task = name.rsplit('.', 1)[0]
 cp = pathlib.Path(str(sp) + '.' + task + '.' + role)
 with open(str(cp) + '.lock', 'a') as lock:
  fcntl.flock(lock, fcntl.LOCK_EX); n = int(cp.read_text() if cp.exists() else '0') + 1
  pathlib.Path(str(cp) + '.new').write_text(str(n)); os.replace(str(cp) + '.new', str(cp))
 table = json.loads(sp.read_text()) if sp.exists() else {}
 for k in (task+'.'+role+'.'+str(n), task+'.'+role+'.*', '*.'+role+'.'+str(n), '*.'+role+'.*'):
  if k in table: sc = table[k]; break
# Noted only once it is counted: a test that kills this as soon as it sees the call must not leave half a count,
# which the next call would break on.
with open(os.environ['CALLS'], 'a') as f: f.write(role+'\\n')
if os.environ.get('EVENTS'):
 with open(os.environ['EVENTS'], 'a') as f: f.write(name+' '+role+' '+str(time.time())+'\\n')
if os.environ.get('TMPS'):
 with open(os.environ['TMPS'], 'a') as f: f.write(role+' '+os.environ.get('TMPDIR', '')+' '+str(os.path.isdir(os.environ.get('TMPDIR', '')))+'\\n')
if os.environ.get('CWDS'):
 with open(os.environ['CWDS'], 'a') as f: f.write(os.getcwd()+'\\n')
if os.environ.get('SEES'):
 with open(os.environ['SEES'], 'a') as f: f.write(role+' '+' '.join(sorted(n for n in os.listdir('.') if n != '.git'))+'\\n')
# 'detached': a tool command in a session of its own, holding a child, as a test runner's web server
# does (#129). Started before any sleep, so a timeout finds it running. It tells its own number first: whoever sees the child's
# finds both.
if sc.get('detached'):
 import subprocess; dp = os.environ['SCENARIO']+'.detpid'
 subprocess.Popen(['/bin/sh','-c','echo $$ > "$0"; sleep 60 & echo $! > "$0.child"; wait', dp], start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
# 'half': what the implementer has written by then, as one that is stopped in the middle of its work.
if sc.get('half') and not qa: pathlib.Path(name).write_text(sc['half']+'\\n')
if sc.get('sleep'): time.sleep(sc['sleep'])
# 'until': a file that something else makes, waited for at most 60 s, so that two tasks end in the order a test needs.
if sc.get('until'):
 waited = time.time() + 60
 while time.time() < waited and not os.path.exists(sc['until']): time.sleep(0.05)
# 'continue_fails': the harness cannot continue the session it was asked to (exit 1, as claude does).
if cont is not None and sc.get('continue_fails'):
 sys.stderr.write('No conversation found with session ID: '+cont+'\\n'); sys.exit(1)
# B_UNTIL_C: b's implementer runs until c's has started (at most 60 s), so a scheduler that
# held c back until b finished would show it, on a slow machine as on a fast one.
if name == 'b.txt' and not qa and os.environ.get('B_UNTIL_C'):
 waited = time.time() + 60
 while time.time() < waited and 'c.txt dwarf' not in pathlib.Path(os.environ['EVENTS']).read_text(): time.sleep(0.05)
if not qa:
 if os.environ.get('SLEEP'): time.sleep(10)
 if not sc.get('no_edit'): pathlib.Path(name).write_text(sc.get('content', os.environ.get('CONTENT','implemented'))+'\\n')
 for k, v in (sc.get('files') or {}).items(): pathlib.Path(k).parent.mkdir(parents=True, exist_ok=True); pathlib.Path(k).write_text(v)
 for k in sc.get('delete') or []: pathlib.Path(k).unlink()
 if sc.get('background'):
  import subprocess; q = subprocess.Popen(['sleep','60'], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
  pathlib.Path(os.environ['SCENARIO']+'.bgpid').write_text(str(q.pid))
 if sc.get('self_commit'):
  import subprocess; subprocess.run(['git','add','-A'], check=True); subprocess.run(['git','commit','-qm','implementer self-commit'], check=True)
 if os.environ.get('STAGED'):
  import subprocess; subprocess.run(['git','add',name], check=True)
else:
 if os.environ.get('MUTATE') or sc.get('mutate'): pathlib.Path(name).write_text('tampered\\n')
 # 'writes': files the reviewer leaves in its copy, as a test run's bytecode or caches do.
 for k, v in (sc.get('writes') or {}).items(): pathlib.Path(k).parent.mkdir(parents=True, exist_ok=True); pathlib.Path(k).write_text(v)
 # 'reads': files the reviewer can see in its copy, appended to $READS (a link's target goes with its worktree).
 for k in sc.get('reads') or []: open(os.environ['READS'], 'a').write(pathlib.Path(k).read_text())
 if os.environ.get('SOURCE'): pathlib.Path(os.environ['SOURCE'],'change.txt').write_text('source tampered\\n')
verdict = 'FAIL' if name == 'a.txt' and os.environ.get('FAIL_A') else os.environ.get('VERDICT','PASS')
result = ('FORGE_VERDICT: '+verdict) if qa else 'implemented'
if qa and (sc.get('findings') is not None or sc.get('verdict') is not None):
 v = sc.get('verdict', verdict); result = (sc['findings']+'\\n' if sc.get('findings') else '') + ('' if v == 'none' else 'FORGE_VERDICT: '+v)
elif not qa and sc.get('message') is not None: result = sc['message']
if sc.get('empty'): result = ''
# 'cutoff': the model stopped at its output limit before it replied (#277): no final message, and
# the stream says why (claude: stop_reason max_tokens; opencode: the last step finishes on length).
if sc.get('cutoff'): result = ''
if sc.get('stderr'): sys.stderr.write(sc['stderr']+'\\n')
if sc.get('stdout') is not None: print(sc['stdout']); sys.exit(sc.get('rc', 0))
if '-o' in a:
 pathlib.Path(a[a.index('-o')+1]).write_text(result)
 import json
 # codex exec --json: the thread id is the first line, then the turn's tokens
 print(json.dumps({'type':'thread.started','thread_id':'%s'}))
 print(json.dumps({'type':'turn.completed','usage':{'input_tokens':20,'cached_input_tokens':5,'output_tokens':3}}))
elif '--output-format' in a:
 import json
 # claude's and openclaude's stream-json: the session, what the model said, then the result
 if a[a.index('--output-format')+1] == 'stream-json':
  print(json.dumps({'type':'system','subtype':'init','session_id':'%s','model':'fake'}))
  print(json.dumps({'type':'assistant','message':{'id':'msg_1','role':'assistant','content':[{'type':'text','text':result}],'usage':{'input_tokens':1,'output_tokens':1}}}))
 print(json.dumps(dict({'type':'result', 'is_error':bool(sc.get('is_error')), 'result':result, 'usage':{'input_tokens':10,'cache_read_input_tokens':2,'cache_creation_input_tokens':3,'output_tokens':4}}, **({'stop_reason':'max_tokens'} if sc.get('cutoff') else {}))))
elif '--format' in a and a[a.index('--format')+1] == 'json':
 import json   # opencode: one event per line, each step closed with its tokens
 for e in [{'type':'step_start','part':{}}, {'type':'text','part':{'text':'Looking around first.'}},
           {'type':'tool_use','part':{'tool':'bash','callID':'c1','state':{'status':'completed','input':{'command':'ls'},'output':'x'}}},
           {'type':'step_finish','part':{'tokens':{'input':6,'output':2,'reasoning':1,'cache':{'read':3,'write':1}}}},
           {'type':'step_start','part':{}}] + ([{'type':'step_finish','part':{'reason':'length','tokens':{'input':4,'output':32000,'reasoning':0,'cache':{'read':5,'write':0}}}}] if sc.get('cutoff') else [
           {'type':'text','part':{'text':result}},
           {'type':'step_finish','part':{'tokens':{'input':4,'output':3,'reasoning':0,'cache':{'read':5,'write':0}}}}]):
  print(json.dumps(dict(e, sessionID='ses_fake')))
else: print(result)
sys.exit(sc.get('rc', 0))
''' % (CODEX_THREAD, CLAUDE_SESSION)
# The fake CLI runs from a temporary repository, so give it the adapter path.
FAKE = FAKE.replace('import json, fcntl',
                    'import json; sys.path.insert(0, %r); import forge_flock as fcntl' % str(ROOT / 'scripts'))

def link_tools(bin_dir, names):
 """Symlink each allowlisted tool into bin_dir and return the PATH that reaches them.
 A tool that is a script may be a wrapper that runs the next copy of itself on PATH: Claude Code's
 cloud sessions put such an rm guard first on PATH. With bin_dir alone on PATH it finds no next rm,
 fails with "rm: command not found" and removes nothing. So for a script, the next copy on PATH goes
 in bin_dir/next, which follows bin_dir on the returned PATH."""
 entries=os.environ.get('PATH','').split(os.pathsep)
 later_dir=bin_dir/'next'
 for name in names:
  binary=shutil.which(name)
  if not binary: continue
  (bin_dir/name).symlink_to(binary)
  try:
   with open(binary,'rb') as f: script=f.read(2)==b'#!'
  except OSError: script=False
  here=os.path.dirname(binary)
  if not script or here not in entries: continue
  later=shutil.which(name, path=os.pathsep.join(entries[entries.index(here)+1:]))
  if later:
   later_dir.mkdir(exist_ok=True); (later_dir/name).symlink_to(later)
 return str(bin_dir)+(':'+str(later_dir) if later_dir.exists() else '')

class ForgeTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
  self.root=Path(self.tmp.name); self.repo=self.root/'repo'; self.repo.mkdir()
  self.bin=self.root/'bin'; self.bin.mkdir()
  for cli in ['codex','claude']:
   p=self.bin/cli; p.write_text(FAKE); p.chmod(0o755)
  tools=link_tools(self.bin, 'bash python3 git tar awk sed grep tr sort wc head tail cat mkdir rm mv cp ln find touch date basename dirname mktemp xargs tee sleep pkill cmp'.split())
  # forge-ripwire.py falls back to ~/.local/bin/ripwire when the binary isn't on PATH
  # (that's where forge-install-ripwire.sh puts it). This env only sandboxes PATH, not
  # HOME, so on any machine that has actually run the installer, dispatch quietly shells
  # out to the real ripwire and appends advisory context to dwarf.prompt/qa.prompt.
  # Tests that assert exact prompt bytes then fail depending on what's installed on the
  # box running them. Ripwire has its own dedicated coverage in test_ripwire.py; here it
  # must stay off so a real local install can't leak into unrelated assertions.
  # Jev is the same story: a developer's ~/.config/forge/jev.json with a key turns it on, and
  # it then picks a verify command on its own (UNVERIFIED becomes FAIL) and calls the network.
  # Its coverage lives in the test_jev*.py files, which point XDG_CONFIG_HOME at a temp dir.
  self.env=dict(os.environ, PATH=tools+(':/usr/bin' if os.environ.get('OSTYPE','') in ('cygwin','msys') or os.path.exists('/usr/bin/cygpath') else ''),  # cygwin: tools reached by symlink need their DLLs
    FORGE_MEMORY='off', FORGE_TIMEOUT='0', FORGE_RIPWIRE='off', FORGE_JEV='off', CALLS=str(self.root/'calls'), GIT_AUTHOR_NAME='test', GIT_AUTHOR_EMAIL='test@test', GIT_COMMITTER_NAME='test', GIT_COMMITTER_EMAIL='test@test')
  self.git('init','-q'); (self.repo/'base.txt').write_text('base\n'); self.git('add','.'); self.git('commit','-qm','initial')
 def git(self,*args):
  return subprocess.check_output(['git',*args],cwd=self.repo,env=self.env)
 def scenario(self,table):
  # Per-call behaviour for the fake CLI; see the SCENARIO comment inside FAKE.
  p=self.root/'scenario.json'; p.write_text(json.dumps(table)); self.env['SCENARIO']=str(p); return p
 def calls(self):
  f=self.root/'calls'; return f.read_text().split() if f.exists() else []
 def run_script(self,name,*args):
  return subprocess.run(['bash',str(ROOT/'scripts'/name),*map(str,args)],cwd=self.repo,env=self.env,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
 def solo(self,*args):
  run=self.root/'solo'; run.mkdir(exist_ok=True); (run/'prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL\n')
  return self.run_script('forge-solo.sh',run,'--repo',self.repo,'--dwarf','sol',*args)
 def plan(self,deps='a',files=('a.txt','b.txt')):
  p=self.root/'plan'; p.mkdir()
  (p/'tasks.tsv').write_text(f'a\t-\tlow\t{files[0]}\tsol\topus\tA\nb\t{deps}\tlow\t{files[1]}\tsol\topus\tB\n')
  for id in ['a','b']:
   t=p/'tasks'/id; t.mkdir(parents=True); (t/'prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL TASK_'+id)
  r=self.run_script('forge-parallel.sh','plan',p,'--repo',self.repo,'--no-memory'); self.assertEqual(r.returncode,0,r.stdout)
  return p
 def test_staged_capture(self):
  self.env['STAGED']='1'; r=self.solo(); self.assertEqual(r.returncode,0,r.stdout)
  self.assertIn('implemented',(self.root/'solo/changes.diff').read_text())
 def test_failed_dependency_blocks_dispatch(self):
  p=self.plan(); self.env['FAIL_A']='1'; self.run_script('forge-parallel.sh','run',p)
  self.assertEqual((p/'tasks/b/status').read_text().strip(),'BLOCKED')
  self.assertFalse((p/'tasks/b/dwarf.last').exists())

 def test_existing_work_and_index_preserved(self):
  (self.repo/'base.txt').write_text('user staged\n'); self.git('add','base.txt')
  index=self.git('diff','--cached','--binary')
  (self.repo/'old untracked.txt').write_text('user untracked\n')
  r=self.solo(); self.assertEqual(r.returncode,0,r.stdout)
  self.assertEqual(index,self.git('diff','--cached','--binary'))
  diff=(self.root/'solo/changes.diff').read_text()
  self.assertNotIn('user staged',diff); self.assertNotIn('user untracked',diff)
  self.assertIn('user staged',(self.root/'solo/existing.diff').read_text())
 def test_overlap_directories(self):
  p=self.plan('-',('./src/','src/child.py'))
  self.assertEqual((p/'waves.tsv').read_text(),'1\ta\n2\tb\n')
 def test_review_mutation_invalidated(self):
  self.env['MUTATE']='1'; r=self.solo(); self.assertEqual(r.returncode,5,r.stdout)
  self.assertEqual((self.root/'solo/verdict').read_text().strip(),'INVALIDATED')
  self.assertEqual((self.repo/'change.txt').read_text(),'implemented\n')
 def test_files_a_reviewer_leaves_untracked_in_its_copy_do_not_void_the_review(self):
  # A reviewer that runs the tests leaves bytecode behind; in a repository with no .gitignore
  # that is an untracked file in the review copy, not a change to the reviewed artifact (#95).
  self.scenario({'*.qa.*':{'writes':{'__pycache__/change.cpython-312.pyc':'bytecode'}}})
  r=self.solo(); self.assertEqual(r.returncode,0,r.stdout)
  self.assertEqual((self.root/'solo/verdict').read_text().strip(),'PASS')
  p=self.plan(); r=self.run_script('forge-parallel.sh','run',p); self.assertEqual(r.returncode,0,r.stdout)
  self.assertTrue((p/'tasks/a/merged').exists())
 def test_source_mutation_invalidated(self):
  self.env['SOURCE']=str(self.repo); r=self.solo(); self.assertEqual(r.returncode,5,r.stdout)
 def test_solo_review_prompt_lists_deleted_files_without_their_contents(self):
  # Deleting a 7 MB data directory once made a 7.1M-character review prompt that codex refused
  # outright. The reviewer needs to know a file is gone, not to read every deleted line.
  (self.repo/'data.txt').write_text('DELETED_SENTINEL\n'*3); self.git('add','data.txt'); self.git('commit','-qm','data')
  self.scenario({'change.dwarf.*':{'delete':['data.txt']}})
  r=self.solo(); self.assertEqual(r.returncode,0,r.stdout)
  qa=(self.root/'solo/qa.input').read_text()
  self.assertIn('deleted file mode',qa); self.assertNotIn('DELETED_SENTINEL',qa)
 def test_task_review_prompt_lists_deleted_files_without_their_contents(self):
  (self.repo/'data.txt').write_text('DELETED_SENTINEL\n'*3); self.git('add','data.txt'); self.git('commit','-qm','data')
  p=self.plan('-'); self.scenario({'a.dwarf.*':{'delete':['data.txt']}})
  r=self.run_script('forge-parallel.sh','run',p); self.assertEqual(r.returncode,0,r.stdout)
  qa=(p/'tasks/a/qa.input').read_text()
  self.assertIn('deleted file mode',qa); self.assertNotIn('DELETED_SENTINEL',qa)
 def test_complete_requirements(self):
  r=self.solo(); self.assertEqual(r.returncode,0,r.stdout)
  self.assertIn('REQUIREMENT_SENTINEL',(self.root/'solo/qa.input').read_text())
 def test_unavailable_qa_preflight(self):
  r=self.solo('--qa','opus::openclaude')
  self.assertNotEqual(r.returncode,0,r.stdout)
  self.assertFalse((self.root/'calls').exists())
 def test_missing_required_flag(self):
  cli=self.bin/'claude'; cli.write_text('#!/bin/sh\necho --model\n'); cli.chmod(0o755)
  r=self.solo(); self.assertEqual(r.returncode,3,r.stdout)
  self.assertFalse((self.root/'calls').exists())
 def test_bad_effort(self):
  r=self.run_script('forge-dispatch.sh','doctor','--spec','literal:typo:codex')
  self.assertEqual(r.returncode,2,r.stdout); self.assertFalse((self.root/'calls').exists())
 def test_verdict_requires_final_standalone_line(self):
  self.env['VERDICT']='PASS\nprose'; r=self.solo(); self.assertEqual(r.returncode,0,r.stdout)
  self.assertEqual((self.root/'solo/verdict').read_text().strip(),'UNKNOWN')
 def test_verdict_accepts_prompt_gloss(self):
  self.env['VERDICT']='PASS   \u2014 no confirmed correctness bug (style nits are not failures)'; r=self.solo(); self.assertEqual(r.returncode,0,r.stdout)
  self.assertEqual((self.root/'solo/verdict').read_text().strip(),'PASS')
 def test_timeout(self):
  self.env['SLEEP']='1'; r=self.solo('--timeout','1'); self.assertEqual(r.returncode,7,r.stdout)
 def test_retry_rechecks_dependencies(self):
  p=self.plan(); self.env['VERDICT']='FAIL'; self.run_script('forge-parallel.sh','run',p)
  before=(self.root/'calls').read_text()
  r=self.run_script('forge-parallel.sh','retry',p,'b'); self.assertEqual(r.returncode,5,r.stdout)
  self.assertEqual(before,(self.root/'calls').read_text())
 def test_failed_integration_check_blocks_user_merge(self):
  p=self.plan(); parent=self.git('rev-parse','HEAD')
  r=self.run_script('forge-parallel.sh','run',p,'--verify','echo check-output; exit 9')
  self.assertEqual(r.returncode,5,r.stdout)
  self.assertEqual((p/'verification.exit').read_text().strip(),'9')
  self.assertIn('check-output',(p/'verification.log').read_text())
  r=self.run_script('forge-parallel.sh','integrate',p,'--approved')
  self.assertEqual(r.returncode,5,r.stdout); self.assertEqual(parent,self.git('rev-parse','HEAD'))
 def test_parallel_review_mutation_not_merged(self):
  p=self.plan(); self.env['MUTATE']='1'; self.run_script('forge-parallel.sh','run',p)
  self.assertEqual((p/'tasks/a/status').read_text().strip(),'INVALIDATED')
  self.assertFalse((p/'tasks/a/merged').exists())
 def test_preflight_all_tasks_before_dispatch(self):
  p=self.plan(); t=p/'tasks.tsv'; t.write_text(t.read_text().replace('b\ta\tlow\tb.txt\tsol\topus', 'b\ta\tlow\tb.txt\tsol\topus::openclaude'))
  r=self.run_script('forge-parallel.sh','run',p); self.assertNotEqual(r.returncode,0,r.stdout)
  self.assertFalse((self.root/'calls').exists())

 def test_successful_dependencies_and_integration(self):
  p=self.plan(); r=self.run_script('forge-parallel.sh','run',p,'--verify','test -f a.txt && test -f b.txt')
  self.assertEqual(r.returncode,0,r.stdout)
  self.assertEqual((p/'verification.status').read_text().strip(),'PASS')
  self.assertIn('REQUIREMENT_SENTINEL',(p/'tasks/a/qa.input').read_text())
  dwarf=(p/'tasks/a/dwarf.input').read_text()
  self.assertIn('then the tests your change affects',dwarf)
  # A first attempt has nothing to fix, and a run of two tasks still says who owns which files.
  self.assertIn('Implement this task in the repository.',dwarf); self.assertNotIn('Fix the findings above',dwarf)
  self.assertIn('## Ownership and baseline',dwarf); self.assertIn('FORGE_BLOCKED',dwarf)
  self.assertIn('left to forge',(p/'tasks/a/dwarf.input').read_text())   # --verify runs the whole suite after the merge
  self.assertIn('MERGED',(p/'results.tsv').read_text())
  r=self.run_script('forge-parallel.sh','integrate',p,'--approved')
  self.assertEqual(r.returncode,0,r.stdout); self.assertTrue((self.repo/'b.txt').exists())
 def test_retry_then_unblock(self):
  p=self.plan(); self.env['VERDICT']='FAIL'; self.run_script('forge-parallel.sh','run',p)
  self.assertNotIn('left to forge',(p/'tasks/a/dwarf.input').read_text())   # no verification: today's rule
  self.env['VERDICT']='PASS'; self.env['CONTENT']='fixed'
  r=self.run_script('forge-parallel.sh','retry',p,'a'); self.assertEqual(r.returncode,0,r.stdout)
  r=self.run_script('forge-parallel.sh','retry',p,'b'); self.assertEqual(r.returncode,0,r.stdout)
  self.assertTrue((p/'tasks/b/merged').exists())
  self.assertIn('previous attempt was reviewed',(p/'tasks/a/dwarf.input').read_text())
 def test_unchanged_retry_rejected(self):
  # A retry that keeps the code has its answer judged once; the next in a row is refused without a review.
  p=self.plan(); self.env['VERDICT']='FAIL'; self.run_script('forge-parallel.sh','run',p)
  reviews=lambda: (self.root/'calls').read_text().count('qa')
  before=reviews(); r=self.run_script('forge-parallel.sh','retry',p,'a')
  self.assertEqual(r.returncode,5,r.stdout); self.assertEqual(before+1,reviews())
  self.env['VERDICT']='PASS'; r=self.run_script('forge-parallel.sh','retry',p,'a')
  self.assertEqual(r.returncode,5,r.stdout); self.assertEqual(before+1,reviews())
 def test_integration_branch_mutation_rejected(self):
  p=self.plan(); self.run_script('forge-parallel.sh','run',p)
  wt=Path((p/'wt_root').read_text().strip())/'_integration'
  subprocess.run(['git','commit','--allow-empty','-qm','unreviewed'],cwd=wt,env=self.env,check=True)
  r=self.run_script('forge-parallel.sh','integrate',p,'--approved'); self.assertEqual(r.returncode,3,r.stdout)
 def test_default_timeout_returns_promptly(self):
  self.env.pop('FORGE_TIMEOUT'); r=self.solo(); self.assertEqual(r.returncode,0,r.stdout)

 def test_export_ignore_does_not_hide_review_files(self):
  self.env['FORGE_KEEP_SNAPSHOTS']='1'   # the snapshot is read after its review (#139)
  (self.repo/'.gitattributes').write_text('base.txt export-ignore\n')
  self.git('add','.gitattributes'); self.git('commit','-qm','attributes')
  r=self.solo(); self.assertEqual(r.returncode,0,r.stdout)
  review=next((self.root/'solo').glob('review-*'))
  self.assertTrue((review/'base.txt').exists())
 def test_verification_mutation_blocks_integration(self):
  p=self.plan(); parent=self.git('rev-parse','HEAD')
  r=self.run_script('forge-parallel.sh','run',p,'--verify','echo corrupt > a.txt')
  self.assertEqual(r.returncode,5,r.stdout)
  r=self.run_script('forge-parallel.sh','integrate',p,'--approved')
  self.assertEqual(r.returncode,5,r.stdout); self.assertEqual(parent,self.git('rev-parse','HEAD'))
 def test_native_review_informational(self):
  r=self.solo('--qa','sol','--native-review'); self.assertEqual(r.returncode,0,r.stdout)
  self.assertEqual((self.root/'solo/verdict').read_text().strip(),'UNKNOWN')
 def test_native_review_wrong_harness_rejected_before_dispatch(self):
  r=self.solo('--native-review'); self.assertEqual(r.returncode,2,r.stdout)
  self.assertFalse((self.root/'calls').exists())
 def test_routing_and_clamping(self):
  for name in ['openclaude','opencode','agy']:
   cli=self.bin/name; cli.write_text(FAKE); cli.chmod(0o755)
  for spec,model,effort in [('sol','gpt-6.2-sol','medium'),('sol:ultra:openclaude','gpt-6.2-sol','max'),('gemini-pro:medium','gemini-3.1-pro','low'),('opus-4.6::antigravity','claude-opus-4-6-thinking','<harness default>'),('grok-4.6::opencode','github-copilot/grok-4.6','<harness default>')]:
   with self.subTest(spec=spec):
    r=self.run_script('forge-dispatch.sh','doctor','--spec',spec)
    self.assertEqual(r.returncode,0,r.stdout)
    self.assertIn('model='+model,r.stdout); self.assertIn('effort='+effort,r.stdout)
  self.assertFalse((self.root/'calls').exists())

 def test_force_staged_ignored_file_captured(self):
  (self.repo/'.gitignore').write_text('change.txt\n')
  self.git('add','.gitignore'); self.git('commit','-qm','ignore')
  cli=self.bin/'codex'; cli.write_text(FAKE.replace("['git','add',name]", "['git','add','-f',name]")); cli.chmod(0o755)
  self.env['STAGED']='1'; r=self.solo(); self.assertEqual(r.returncode,0,r.stdout)
  self.assertIn('implemented',(self.root/'solo/changes.diff').read_text())


 def test_large_unicode_prompt_stdin_fifo(self):
  payload=('要求 café 😀\n'*20000).encode()
  for mode in ('file','stdin','fifo'):
   run=self.root/mode; run.mkdir(); source=self.root/(mode+'.input')
   args=['bash',str(ROOT/'scripts/forge-dispatch.sh'),'dwarf','sol','--repo',str(self.repo),'--run-dir',str(run),'--output','summary','--prompt-file']
   if mode == 'fifo':
    os.mkfifo(source)
    writer=threading.Thread(target=lambda: source.write_bytes(payload)); writer.start()
   elif mode == 'file': source.write_bytes(payload)
   args.append('-' if mode == 'stdin' else str(source))
   result=subprocess.run(args,input=payload if mode == 'stdin' else None,env=self.env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=8)
   if mode == 'fifo': writer.join(timeout=1)
   self.assertEqual(result.returncode,0,result.stdout)
   self.assertEqual((run/'dwarf.prompt').read_bytes(),payload)
   self.assertNotIn('要求',(run/'dwarf.cmd').read_text())
 def test_whitespace_rejected(self):
  run=self.root/'empty'; run.mkdir(); prompt=self.root/'whitespace'; prompt.write_text(' \t\r\n\v\f'*2000)
  r=self.run_script('forge-dispatch.sh','dwarf','sol','--repo',self.repo,'--run-dir',run,'--prompt-file',prompt)
  self.assertEqual(r.returncode,2,r.stdout)
  metrics=json.loads(next(run.glob('attempts/*/metrics.json')).read_text())
  self.assertEqual(metrics['exit_code'],2); self.assertIsNone(metrics['input_tokens'])
 def test_a_task_worktree_deleted_by_hand_is_made_again(self):
  p=self.plan(deps='-')
  run_id=(p/'run_id').read_text().strip()
  wt=self.repo.resolve().parent/'.forge-worktrees'/run_id/'a'
  subprocess.run(['git','-C',str(self.repo),'worktree','add','-q','-b','forge/%s/a'%run_id,str(wt)],check=True,env=self.env)
  shutil.rmtree(wt)   # still registered: a plain `worktree add` refuses the path
  r=self.run_script('forge-parallel.sh','run',p); self.assertEqual(r.returncode,0,r.stdout)
  self.assertTrue((p/'tasks'/'a'/'merged').exists(),r.stdout)
 def test_summary_and_native_usage(self):
  r=self.solo(); self.assertEqual(r.returncode,0,r.stdout)
  self.assertNotIn('turn.completed',r.stdout)
  run=self.root/'solo'
  report=self.run_script('forge-dispatch.sh','report',run)
  records=json.loads(report.stdout)['attempts']
  dwarf=next(x for x in records if x['role']=='dwarf')
  qa=next(x for x in records if x['role']=='qa')
  self.assertEqual(dwarf['input_tokens'],20); self.assertEqual(dwarf['cached_input_tokens'],5)
  self.assertEqual(qa['input_tokens'],15)
  self.assertEqual((run/'qa.last').read_text().strip(),'FORGE_VERDICT: PASS')
  self.assertIn('turn.completed',(run/'dwarf.log').read_text())
  solo=[x for x in records if x['role']=='solo']
  self.assertTrue(any(x['elapsed_s']['snapshot']>0 for x in solo), solo)
 def test_full_output_and_attempt_history(self):
  r=self.solo('--output','full'); self.assertEqual(r.returncode,0,r.stdout); self.assertIn('turn.completed',r.stdout)
  self.env['CONTENT']='second'; r=self.solo()
  records=list((self.root/'solo').glob('attempts/dwarf-*/dwarf.last'))
  self.assertEqual(len(records),2)
 def test_context_once(self):
  run=self.root/'solo'; run.mkdir(); approach=self.root/'approach'; approach.write_text('APPROACH_SENTINEL\n')
  r=self.solo('--approach',approach); self.assertEqual(r.returncode,0,r.stdout)
  qa=(run/'qa.input').read_text()
  self.assertEqual(qa.count('REQUIREMENT_SENTINEL'),1); self.assertEqual(qa.count('APPROACH_SENTINEL'),1)
  self.assertNotIn('Edit the files in this repository directly',qa)
 def test_help_cache_shared_and_invalidated(self):
  self.env['HELPS']=str(self.root/'helps'); p=self.plan()
  r=self.run_script('forge-parallel.sh','run',p); self.assertEqual(r.returncode,0,r.stdout)
  self.assertEqual((self.root/'helps').read_text().count('help'),2)
  self.env['FORGE_CAPABILITY_CACHE']=str(p/'capabilities')
  cli=self.bin/'codex'; cli.write_text(cli.read_text()+'\n# changed executable\n')
  r=self.run_script('forge-dispatch.sh','doctor','--spec','sol'); self.assertEqual(r.returncode,0,r.stdout)
  self.assertEqual((self.root/'helps').read_text().count('help'),3)
 def test_dependent_starts_before_unrelated_task_finishes(self):
  p=self.plan('-')
  with (p/'tasks.tsv').open('a') as f: f.write('c\ta\tlow\tc.txt\tsol\topus\tC\n')
  t=p/'tasks/c'; t.mkdir(); (t/'prompt.md').write_text('Implement TASK_c')
  self.env['EVENTS']=str(self.root/'events'); self.env['B_UNTIL_C']='1'
  r=self.run_script('forge-parallel.sh','run',p,'--max-parallel','2'); self.assertEqual(r.returncode,0,r.stdout)
  events=(self.root/'events').read_text().splitlines()
  c=next(float(x.split()[-1]) for x in events if x.startswith('c.txt dwarf'))
  b=next(float(x.split()[-1]) for x in events if x.startswith('b.txt qa'))
  self.assertLess(c,b,events)
  self.assertNotIn('b              low     MERGED',(t/'baseline.capsule').read_text())
 def test_resume_does_not_retry_failed_tasks(self):
  p=self.plan(); self.env['FAIL_A']='1'; self.run_script('forge-parallel.sh','run',p)
  before=(self.root/'calls').read_text()
  self.run_script('forge-parallel.sh','run',p)
  self.assertEqual(before,(self.root/'calls').read_text())
 def test_snapshot_modes_symlinks_deletions_independent(self):
  self.env['FORGE_KEEP_SNAPSHOTS']='1'   # the snapshot is read after its review (#139)
  (self.repo/'executable').write_text('#!/bin/sh\n'); (self.repo/'executable').chmod(0o755)
  (self.repo/'link').symlink_to('base.txt')
  self.git('add','.'); self.git('commit','-qm','modes')
  r=self.solo(); self.assertEqual(r.returncode,0,r.stdout)
  review=next((self.root/'solo').glob('review-*'))
  self.assertTrue((review/'link').is_symlink()); self.assertTrue((review/'executable').stat().st_mode & 0o111)
  self.assertFalse((review/'.git/objects/info/alternates').exists())
  subprocess.run(['git','fsck','--full'],cwd=review,env=self.env,check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)

 def test_prompt_alias_does_not_truncate(self):
  run=self.root/'alias'; run.mkdir(); prompt=run/'dwarf.prompt'; prompt.write_bytes(b'EXACT\r\n\n')
  alias=self.root/'prompt-alias'; alias.symlink_to(prompt)
  r=self.run_script('forge-dispatch.sh','dwarf','sol','--repo',self.repo,'--run-dir',run,'--prompt-file',alias)
  self.assertEqual(r.returncode,0,r.stdout); self.assertEqual(prompt.read_bytes(),b'EXACT\r\n\n')
 def test_zero_capacity_rejected(self):
  p=self.plan(); r=self.run_script('forge-parallel.sh','run',p,'--max-parallel','00')
  self.assertEqual(r.returncode,2,r.stdout); self.assertFalse((self.root/'calls').exists())
 def test_whitespace_locale_equivalence(self):
  for value in (' ', '\t', '\r', '\n', '\v', '\f', '\u00a0', '\u2003', '\u2028', '😀'):
   source=self.root/'space'; source.write_text(value)
   old=subprocess.run(['/bin/bash','-c','p="$(cat "$1")"; [ -n "${p//[[:space:]]/}" ]','check',str(source)],env=self.env)
   new=subprocess.run(['/bin/bash','-c',"grep -q '[^[:space:]]' \"$1\"",'check',str(source)],env=self.env)
   self.assertEqual(old.returncode==0,new.returncode==0,repr(value))

 def test_active_directory_overlap_serialized(self):
  p=self.plan('-',('src','src/child.py')); self.env['EVENTS']=str(self.root/'events')
  r=self.run_script('forge-parallel.sh','run',p,'--max-parallel','2'); self.assertEqual(r.returncode,0,r.stdout)
  events=(self.root/'events').read_text().splitlines()
  a=next(float(x.split()[-1]) for x in events if x.startswith('a.txt qa'))
  b=next(float(x.split()[-1]) for x in events if x.startswith('b.txt dwarf'))
  self.assertLess(a,b,events)
 def test_concurrent_plan_operation_rejected_before_dispatch(self):
  p=self.plan()
  with (p/'schedule.lock').open('a') as lock:
   fcntl.flock(lock,fcntl.LOCK_EX | fcntl.LOCK_NB)
   r=self.run_script('forge-parallel.sh','run',p)
  self.assertEqual(r.returncode,3,r.stdout); self.assertFalse((self.root/'calls').exists())
 def test_missing_prompt_does_not_archive_stale_input(self):
  r=self.solo(); self.assertEqual(r.returncode,0,r.stdout)
  run=self.root/'solo'
  r=self.run_script('forge-dispatch.sh','dwarf','sol','--repo',self.repo,'--run-dir',run,'--prompt-file',self.root/'missing')
  self.assertEqual(r.returncode,2,r.stdout)
  records=[json.loads(p.read_text()) for p in run.glob('attempts/dwarf-*/metrics.json')]
  failed=next(x for x in records if x['exit_code']==2)
  self.assertIsNone(failed['prompt_bytes']);self.assertIsNone(failed['input_tokens'])
 def test_plan_names_large_tasks_and_missing_acceptance_criteria(self):
  # Advisory only: the table and the exit code are what they would be without the notes.
  p=self.root/'plan'; p.mkdir()
  files=','.join('f%d.txt'%i for i in range(9))
  (p/'tasks.tsv').write_text(f'big\t-\thigh\t{files}\tsol\topus\tBig\nok\t-\tlow\tok.txt\tsol\topus\tOk\n'
                            'suite\t-\tlow\ts.txt\tsol\topus\tSuite\nci\t-\tlow\tc.txt\tsol\topus\tCi\n')
  (self.repo/'.forge').mkdir(exist_ok=True); (self.repo/'.forge/verify').write_text('./ci.sh --all && echo done\n')
  accept='\n\n## Acceptance criteria\n\n- ok.txt says implemented\n- `%s` passes\n'
  # The whole suite named outside the acceptance criteria, or a selected test, is not asking for it.
  for i,text in (('big','Implement change. TASK_big '+'x'*9500),('ok','Implement change. `bash tests/check.sh` is slow.'+accept%'cargo test parser'),
                 ('suite','Implement change.'+accept%'bash tests/check.sh'),('ci','Implement change.'+accept%'./ci.sh  --all')):
   (p/'tasks'/i).mkdir(parents=True); (p/'tasks'/i/'prompt.md').write_text(text)
  r=self.run_script('forge-parallel.sh','plan',p,'--repo',self.repo,'--no-memory'); self.assertEqual(r.returncode,0,r.stdout)
  notes=[l.split() for l in r.stdout.split('task size and acceptance criteria')[1].split('decomposition limits:')[0].splitlines()[1:] if l.strip()]
  self.assertEqual([(n[0],' '.join(n[1:3])) for n in notes],[('big','large prompt'),('big','touches 9'),('big','no acceptance'),
                   ('suite','acceptance criteria'),('ci','acceptance criteria')])
  self.assertIn('whole suite (`bash tests/check.sh`)',r.stdout); self.assertIn('whole suite (`./ci.sh --all`)',r.stdout)
  self.assertIn('at 7-10K passed review',r.stdout)

 def test_solo_run_records_its_outcome(self):
  # One row per invocation: epoch, attempt (existing rows + 1), status, infra class, dwarf spec.
  # Verdict words win over the exit code; without a verdict the exit code decides.
  cases=[
   ('PASS', {}, {}, [], 0, 'PASS', ''),
   ('FAIL', {'VERDICT':'FAIL'}, {}, [], 0, 'FAIL', ''),
   ('NOCHANGES', {}, {'change.dwarf.1':{'no_edit':True,'message':'nothing in the tree needs an edit'}}, [], 5, 'NOCHANGES', ''),
   ('INFRA', {}, {'change.dwarf.1':{'rc':1,'stderr':'Claude AI usage limit reached|1760000000'}}, [], 8, 'INFRA', 'usage_limit'),
   ('QA-INFRA', {}, {'change.qa.1':{'rc':1,'is_error':True,'verdict':'none','findings':"You've hit your usage limit. Try again in 2 hours."}}, [], 8, 'INFRA', 'usage_limit'),
   ('ERROR', {}, {'change.dwarf.1':{'rc':1,'stderr':'Traceback: something unrelated broke'}}, [], 4, 'ERROR', ''),
   ('TIMEOUT', {'SLEEP':'1'}, {}, ['--timeout','1'], 7, 'TIMEOUT', ''),
  ]
  for name, env, table, extra, rc, status, infra in cases:
   with self.subTest(outcome=name):
    for p in self.root.glob('scenario.json*'): p.unlink()
    self.git('reset','-q','--hard'); self.git('clean','-qfd')
    solo=self.root/'solo'
    if solo.exists(): shutil.rmtree(solo)
    for key in ('VERDICT','SLEEP','SCENARIO'): self.env.pop(key, None)
    self.env.update(env)
    if table: self.scenario(table)
    r=self.solo(*extra)
    self.assertEqual(r.returncode, rc, r.stdout)
    self.assertEqual((solo/'status').read_text().strip(), status)
    self.assertEqual((solo/'dwarf.spec').read_text().strip(), 'sol')
    self.assertEqual((solo/'qa.spec').read_text().strip(), 'opus')
    self.assertFalse((solo/'run_id').exists())
    if status in ('PASS','FAIL','NOCHANGES'):
     self.assertEqual((solo/'verdict').read_text().strip(), status)
    else:
     self.assertFalse((solo/'verdict').exists())
    rows=[line.split('\t') for line in (solo/'attempts.tsv').read_text().splitlines()]
    self.assertEqual(len(rows), 1, rows)
    self.assertTrue(rows[0][0].isdigit() and int(rows[0][0]) > 0)
    self.assertEqual(rows[0][1:], ['1', status, infra, 'sol'])

 def test_solo_rerun_that_fails_before_qa_drops_the_previous_pass(self):
  # Doctor rejects the QA harness before any dispatch, which is before the old
  # verdict removal. A dead re-run must not keep reading as the earlier PASS.
  r=self.solo()
  self.assertEqual(r.returncode, 0, r.stdout)
  run=self.root/'solo'
  self.assertEqual((run/'verdict').read_text().strip(), 'PASS')
  r=self.solo('--qa','opus::openclaude')
  self.assertNotEqual(r.returncode, 0, r.stdout)
  self.assertEqual((run/'status').read_text().strip(), 'ERROR')
  self.assertFalse((run/'verdict').exists())
  self.assertEqual((run/'dwarf.spec').read_text().strip(), 'sol')
  self.assertEqual((run/'qa.spec').read_text().strip(), 'opus::openclaude')
  self.assertFalse((run/'run_id').exists())
  rows=[line.split('\t') for line in (run/'attempts.tsv').read_text().splitlines()]
  self.assertEqual([row[1:] for row in rows], [['1','PASS','','sol'],['2','ERROR','','sol']])

 def test_solo_infra_retry_records_the_dwarf_class(self):
  # A QA quota stop leaves qa.infra. The retry stops at the dwarf with auth, so
  # attempts.tsv must record auth whatever the two files' timestamps say.
  self.scenario({'change.qa.1':{'rc':1,'is_error':True,'verdict':'none','findings':"You've hit your usage limit. Try again in 2 hours."}})
  r=self.solo()
  self.assertEqual(r.returncode, 8, r.stdout)
  run=self.root/'solo'
  self.assertEqual((run/'qa.infra').read_text().splitlines()[0], 'class=usage_limit')
  for p in self.root.glob('scenario.json*'): p.unlink()
  self.env.pop('SCENARIO', None)
  self.scenario({'change.dwarf.1':{'rc':1,'stderr':'authentication failed'}})
  r=self.solo()
  self.assertEqual(r.returncode, 8, r.stdout)
  self.assertIn('infrastructure failure (auth)', r.stdout)
  self.assertFalse((run/'qa.infra').exists())
  self.assertTrue((run/'dwarf.infra').read_text().startswith('class=auth\n'))
  rows=[line.split('\t') for line in (run/'attempts.tsv').read_text().splitlines()]
  self.assertEqual([row[1:] for row in rows], [['1','INFRA','usage_limit','sol'],['2','INFRA','auth','sol']])

 def test_run_records_each_dispatch_session(self):
  # codex's thread id and claude's session id, kept for a later round. Nothing reads them yet.
  p=self.plan(); r=self.run_script('forge-parallel.sh','run',p); self.assertEqual(r.returncode,0,r.stdout)
  for task in ('a','b'):
   directory=p/'tasks'/task
   for role, sid in (('dwarf',CODEX_THREAD),('qa',CLAUDE_SESSION)):
    self.assertEqual((directory/(role+'.session')).read_text(), sid+'\n', task+' '+role)
    archives=list((directory/'attempts').glob(role+'-*'))
    self.assertTrue(archives, task+' '+role)
    for archive in archives:
     self.assertEqual((archive/(role+'.session')).read_text(), sid+'\n')
     self.assertEqual(json.loads((archive/'metrics.json').read_text())['session_id'], sid)

 def test_solo_dry_run_writes_no_status(self):
  run=self.root/'solo'
  run.mkdir(); (run/'verdict').write_text('PASS\n')
  r=self.solo('--dry-run')
  self.assertEqual(r.returncode, 0, r.stdout)
  for name in ('status','attempts.tsv','dwarf.spec','qa.spec','run_id'):
   self.assertFalse((run/name).exists(), name)
  self.assertEqual((run/'verdict').read_text(), 'PASS\n')

class RetroRouteTests(unittest.TestCase):
    """`forge retro note` reaches forge-retro.py. A missing plan is that command's exit 3,
    not the launcher's unknown-command exit 2."""

    def test_forge_retro_note_is_routed(self):
        home = tempfile.TemporaryDirectory()
        self.addCleanup(home.cleanup)
        env = dict(os.environ, HOME=home.name)
        forge = str(ROOT / 'forge')
        helped = subprocess.run([forge, 'retro', '--help'], capture_output=True, text=True, env=env)
        self.assertEqual(helped.returncode, 0, helped.stderr)
        self.assertIn('usage: forge retro', helped.stdout)
        bare = subprocess.run([forge, 'retro'], capture_output=True, text=True, env=env)
        self.assertEqual((bare.returncode, bare.stdout), (2, ''))
        self.assertEqual(bare.stderr, helped.stdout)
        usage = subprocess.run([forge, 'retro', 'note'], capture_output=True, text=True, env=env)
        self.assertEqual(usage.returncode, 2, usage.stderr)
        self.assertIn('usage: forge retro note', usage.stderr)
        missing = subprocess.run(
            [forge, 'retro', 'note', os.path.join(home.name, 'no-plan'),
             '--type', 'tooling', '--fixable-by', 'forge', '--summary', 'missing command'],
            capture_output=True, text=True, env=env)
        self.assertEqual(missing.returncode, 3, missing.stderr)
        self.assertIn('no-plan', missing.stderr)
        self.assertEqual(missing.stdout, '')

class SummarizeRouteTests(unittest.TestCase):
    """`forge summarize` reaches forge-summarize.py. A missing plan is that command's exit 3,
    not the launcher's unknown-command exit 2."""

    def test_forge_summarize_is_routed(self):
        home = tempfile.TemporaryDirectory()
        self.addCleanup(home.cleanup)
        env = dict(os.environ, HOME=home.name)
        forge = str(ROOT / 'forge')
        listed = subprocess.run([forge, '--help'], capture_output=True, text=True, env=env)
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertIn('\n  summarize ', listed.stdout)
        helped = subprocess.run([forge, 'summarize', '--help'], capture_output=True, text=True, env=env)
        self.assertEqual(helped.returncode, 0, helped.stderr)
        self.assertIn('usage: forge summarize', helped.stdout)
        self.assertIn('--force', helped.stdout)
        self.assertIn('--task', helped.stdout)
        self.assertIn('--json', helped.stdout)
        bare = subprocess.run([forge, 'summarize'], capture_output=True, text=True, env=env)
        self.assertEqual((bare.returncode, bare.stdout), (2, ''))
        self.assertEqual(bare.stderr, helped.stdout)
        missing = subprocess.run(
            [forge, 'summarize', os.path.join(home.name, 'no-plan')],
            capture_output=True, text=True, env=env)
        self.assertEqual(missing.returncode, 3, missing.stderr)
        self.assertIn('no-plan', missing.stderr)
        self.assertEqual(missing.stdout, '')


class BriefRouteTests(unittest.TestCase):
    """`forge brief` reaches forge-brief.py. A missing plan is that command's exit 3,
    not the launcher's unknown-command exit 2."""

    def test_forge_brief_is_routed(self):
        home = tempfile.TemporaryDirectory()
        self.addCleanup(home.cleanup)
        env = dict(os.environ, HOME=home.name, XDG_CONFIG_HOME=os.path.join(home.name, 'cfg'))
        forge = str(ROOT / 'forge')
        listed = subprocess.run([forge, '--help'], capture_output=True, text=True, env=env)
        self.assertRegex(listed.stdout, r'(?m)^  brief  ')
        helped = subprocess.run([forge, 'brief', '--help'], capture_output=True, text=True, env=env)
        self.assertEqual(helped.returncode, 0, helped.stderr)
        self.assertIn('usage: forge brief', helped.stdout)
        bare = subprocess.run([forge, 'brief'], capture_output=True, text=True, env=env)
        self.assertEqual((bare.returncode, bare.stdout), (2, ''))
        self.assertEqual(bare.stderr, helped.stdout)
        usage = subprocess.run([forge, 'brief', 'write'], capture_output=True, text=True, env=env)
        self.assertEqual(usage.returncode, 2, usage.stderr)
        self.assertIn('usage: forge brief write', usage.stderr)
        missing = subprocess.run([forge, 'brief', 'show', os.path.join(home.name, 'no-plan')],
                                 capture_output=True, text=True, env=env)
        self.assertEqual(missing.returncode, 3, missing.stderr)
        self.assertIn('no-plan', missing.stderr)
        self.assertEqual(missing.stdout, '')

if __name__=='__main__': unittest.main()
