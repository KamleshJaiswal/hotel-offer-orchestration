
export const RESERVE_SCRIPT = `
  local existing = redis.call('GET', KEYS[1])

  if existing then
    return {0, existing}
  end

  redis.call(
    'SET',
    KEYS[1],
    ARGV[1],
    'EX',
    ARGV[2],
    'NX'
  )

  return {1, ARGV[1]}
`;

export const UPDATE_IF_OWNER_SCRIPT = `
  local existing = redis.call('GET', KEYS[1])

  if not existing then
    return 0
  end

  local record = cjson.decode(existing)

  if record.status ~= 'PROCESSING' then
    return 0
  end

  if record.owner ~= ARGV[1] then
    return 0
  end

  redis.call(
    'SET',
    KEYS[1],
    ARGV[2],
    'EX',
    ARGV[3]
  )

  return 1
`;
