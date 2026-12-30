// What happens when… Each story is worked out from the Terraform itself (data.json): who may reach whom comes from
// the security group rules, the numbers from the scaling, health check and alarm settings.
export function stories(D) {
  const V = D.vars;
  const block = (address) => D.blocks.find((b) => b.address === address);
  /** A setting's value in a block, with var.x replaced by its default. */
  const setting = (address, key) => {
    const m = new RegExp(`^\\s*${key}\\s*=\\s*(.+)$`, 'm').exec(block(address).code);
    const raw = m[1].trim();
    if (raw.startsWith('var.')) return V[raw.slice(4)];
    return /^[\d*\s]+$/.test(raw) ? raw.split('*').reduce((a, b) => a * Number(b), 1) : raw.replaceAll('"', '');
  };
  const GROUP = { alb: 'alb', api: 'app', db: 'db' };
  /** The rule that lets `from` reach `to` on this port, or null: security groups refuse whatever no rule allows. */
  const rule = (from, to, port) => D.blocks.filter((b) => b.type === 'aws_vpc_security_group_ingress_rule').find((b) => {
    if (!b.code.includes(`= aws_security_group.${GROUP[to]}.id`) || !new RegExp(`^\\s*security_group_id\\s*= aws_security_group\\.${GROUP[to]}\\.id`, 'm').test(b.code)) return false;
    if (setting(b.address, 'from_port') !== port) return false;
    return from === 'internet' ? /cidr_ipv4\s*=\s*"0\.0\.0\.0\/0"/.test(b.code) : b.code.includes(`referenced_security_group_id = aws_security_group.${GROUP[from]}.id`);
  }) ?? null;
  const onlyRule = (to) => D.blocks.find((b) => b.type === 'aws_vpc_security_group_ingress_rule' && new RegExp(`^\\s*security_group_id\\s*= aws_security_group\\.${GROUP[to]}\\.id`, 'm').test(b.code));
  const app = V.container_port;
  const healthy = (n, v = 'v1', extra = {}) => Array.from({ length: n }, () => ({ v, ...extra }));

  // Autoscaling as AWS does it for a CPU target: tasks × CPU ÷ target, rounded up, within the limits.
  const [min, max, target] = [V.desired_count, Math.max(V.max_count, V.desired_count), V.cpu_target];
  const load = 210; // percent of one task
  const steps = [];
  for (let n = min; ;) {
    const cpu = Math.min(100, Math.round(load / n));
    const want = Math.min(max, Math.max(min, Math.ceil((n * cpu) / target)));
    steps.push({ n, cpu });
    if (want <= n) break;
    n = want;
  }
  const hc = 'aws_lb_target_group.api';
  const failAfter = setting(hc, 'interval') * setting(hc, 'unhealthy_threshold');
  const attempt = (from, to, port) => ({ ok: !!rule(from, to, port), rule: rule(from, to, port) ?? onlyRule(to) });
  const tests = (...names) => D.tests.runs.filter((r) => names.includes(r.name));
  const reachTest = 'only_the_load_balancer_reaches_the_api_and_only_the_api_the_database';

  /** One attempt to get in. Whether it is refused comes from the rules, so opening a port changes the story. */
  const door = (from, to, port, way, stop, words, note) => {
    const a = attempt(from, to, port);
    return {
      text: `${words} port ${port}. ${a.ok ? 'It is open.' : 'Refused.'}`,
      note: a.ok ? '' : note,
      tone: a.ok ? 'ok' : 'no',
      code: a.rule.address,
      mark: 'referenced_security_group_id',
      play: (m) => m.send(way, a.ok ? {} : { tone: 'no', stop, label: 'refused' }),
    };
  };

  return [
    {
      id: 'request', name: 'Someone opens the app', say: 'A normal request, from door to database and back.',
      tests: tests(reachTest, 'http_redirects_to_https_once_there_is_a_certificate'),
      steps: [
        { text: 'The request reaches the load balancer, the only part with a public door.', code: rule('internet', 'alb', 443).address, mark: 'cidr_ipv4', play: (m) => m.send('internet-alb') },
        { text: `It passes the request to a healthy task on port ${app}.`, code: rule('alb', 'api', app).address, mark: 'referenced_security_group_id', play: (m) => m.send('alb-api') },
        { text: 'The API asks the database, over TLS. The database refuses plain connections.', code: 'aws_db_parameter_group.main', mark: 'rds.force_ssl', play: (m) => m.send('api-db') },
        { text: 'And the answer goes back the same way.', tone: 'ok', code: 'aws_lb.main', mark: 'drop_invalid_header_fields', play: async (m) => { await m.send('api-db', { back: true, tone: 'ok', ms: 500 }); await m.send('alb-api', { back: true, tone: 'ok', ms: 400 }); await m.send('internet-alb', { back: true, tone: 'ok', ms: 500 }); } },
      ],
    },
    {
      id: 'attack', name: 'Someone tries the back door', say: 'Three attempts to get around the load balancer.',
      tests: tests(reachTest, 'database_is_private_encrypted_and_tls_only'),
      steps: [
        door('internet', 'db', 5432, 'internet-db', 0.855, 'An attacker goes straight for the database on', 'Only the API may connect. The attempt is written to the flow logs.'),
        door('internet', 'api', app, 'internet-api', 0.92, 'Then for the API itself, on'),
        door('alb', 'db', 5432, 'alb-db', 0.95, 'Even from a captured load balancer, the attacker tries the database on'),
        { text: 'The database has no public address either, so there was nothing to find.', tone: 'ok', code: 'aws_db_instance.main', mark: 'publicly_accessible', play: (m) => m.mark('db') },
      ],
    },
    {
      id: 'traffic', name: 'Traffic jumps', say: `Twice as many people as one task can serve. The target is ${target}% CPU.`,
      tests: tests('autoscaling_follows_the_variables', 'rejects_too_many_tasks'),
      steps: [
        ...steps.map(({ n, cpu }, i) => ({
          text: i === 0 ? `${n} task${n > 1 ? 's' : ''} at ${cpu}% CPU. Too hot.` : i < steps.length - 1 ? `${n} tasks now, each at ${cpu}%. Still over the target, so more start.` : `${n} tasks at about ${cpu}%. ${cpu <= target ? 'Back under the target.' : 'That is the most allowed.'}`,
          note: i === 0 ? `Autoscaling waits ${setting('aws_appautoscaling_policy.api_cpu', 'scale_out_cooldown')} seconds between steps up.` : '',
          tone: i === steps.length - 1 ? 'ok' : undefined,
          code: i === 0 ? 'aws_appautoscaling_policy.api_cpu' : 'aws_appautoscaling_target.api', mark: i === 0 ? 'target_value' : 'max_capacity',
          play: async (m) => { m.tasks(healthy(n, 'v1', { cpu, note: `CPU ${cpu}%`, state: cpu > target ? 'hot' : 'on' })); await Promise.all([m.send('internet-alb', { ms: 500 }), m.send('alb-api', { ms: 700 })]); },
        })),
        { text: `When it is quiet again it goes back to ${min}, slowly: ${setting('aws_appautoscaling_policy.api_cpu', 'scale_in_cooldown') / 60} minutes between steps down.`, code: 'aws_appautoscaling_policy.api_cpu', mark: 'scale_in_cooldown', play: (m) => m.tasks(healthy(min)) },
      ],
    },
    {
      id: 'release', name: 'A bad release ships', say: 'Version 2 starts, but it cannot reach the database.',
      tests: tests('images_are_immutable_and_scanned'),
      steps: [
        { text: 'GitHub builds version 2 and pushes the image, tagged with its commit. That tag can never be moved.', code: 'aws_ecr_repository.api', mark: 'image_tag_mutability', play: (m) => m.send('github-ecr') },
        { text: 'A task with version 2 starts beside version 1, which keeps serving.', code: 'aws_ecs_service.api', mark: 'desired_count', play: async (m) => { await m.send('ecr-api'); m.tasks([...healthy(1), { v: 'v2', note: 'starting', state: 'new' }]); } },
        { text: `Its health check fails ${setting(hc, 'unhealthy_threshold')} times in ${failAfter} seconds, so it never gets a visitor.`, tone: 'no', code: hc, mark: 'unhealthy_threshold', play: async (m) => { await m.send('alb-api', { tone: 'no', stop: 0.8 }); m.tasks([...healthy(1), { v: 'v2', note: 'unhealthy', state: 'bad' }]); } },
        { text: 'The circuit breaker gives up on version 2 and puts version 1 back. Nobody noticed.', tone: 'ok', code: 'aws_ecs_service.api', mark: 'rollback', play: async (m) => { m.clear(); m.tasks(healthy(1)); await m.send('internet-alb', { ms: 500 }); await m.send('alb-api', { ms: 400 }); } },
      ],
    },
    {
      id: 'fork', name: 'A copied repository tries to deploy', say: 'Someone forks the app and runs the same workflow.',
      tests: [],
      steps: [
        { text: 'GitHub gives every run a short-lived token that says which repository and branch it is.', code: 'aws_iam_openid_connect_provider.github', mark: 'url', play: (m) => m.mark('github') },
        { text: `The deploy role trusts one subject only: ${V.github_repository}, branch main. The fork is not it.`, tone: 'no', code: 'data.aws_iam_policy_document.github_assume', mark: 'refs/heads/main', play: (m) => m.send('github-ecr', { tone: 'no', stop: 0.75 }) },
        { text: 'There is no access key to steal instead. None is stored anywhere.', tone: 'ok', code: 'aws_iam_role.github_deploy', mark: 'assume_role_policy', play: () => {} },
      ],
    },
    {
      id: 'errors', name: 'The API starts failing', say: 'Errors at three in the morning.',
      tests: [],
      steps: [
        { text: 'Answers come back as errors.', tone: 'no', code: 'aws_cloudwatch_metric_alarm.api_5xx', mark: 'metric_name', play: async (m) => { m.tasks(healthy(1, 'v1', { note: 'errors', state: 'bad' })); await m.send('internet-alb', { ms: 500 }); await m.send('alb-api', { ms: 400, tone: 'no', stop: 0.9 }); } },
        { text: `More than ${setting('aws_cloudwatch_metric_alarm.api_5xx', 'threshold')} in ${setting('aws_cloudwatch_metric_alarm.api_5xx', 'period') / 60} minutes sets off the alarm.`, code: 'aws_cloudwatch_metric_alarm.api_5xx', mark: 'threshold', play: (m) => m.send('api-alarms', { tone: 'alert', ms: 1100 }) },
        { text: 'An e-mail goes out, and another one when it is over.', tone: 'ok', code: 'aws_cloudwatch_metric_alarm.api_5xx', mark: 'ok_actions', play: (m) => { m.mark('alarms'); m.tasks(healthy(1)); } },
      ],
    },
  ];
}
