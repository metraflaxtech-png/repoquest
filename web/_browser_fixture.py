"""Keep staged browser checks offline without hiding unexpected requests."""
import json
import re
from urllib.parse import urlsplit


def mock_trace(route, site):
    """Only acknowledge the demo's sampled performance reports, never errors."""
    request = route.request
    url = urlsplit(request.url)
    if (request.method != 'POST' or url.scheme != 'https'
            or url.netloc != 'o4512694046031872.ingest.us.sentry.io'
            or url.path != '/api/4512694318858240/envelope/'):
        return False
    try:
        header, item, data = [json.loads(line) for line in (request.post_data_buffer or b'').splitlines()]
    except ValueError:
        return False
    if not all(isinstance(value, dict) for value in (header, item, data)):
        return False
    if item.get('type') == 'transaction':
        release = re.search(r'data-release="([^"]+)"', (site / 'index.html').read_text('utf-8'))
        if (not release or data.get('release') != 'repoquest@' + release[1]
                or data.get('type') != 'transaction' or not header.get('event_id')
                or data.get('event_id') != header['event_id'] or not isinstance(data.get('spans'), list)):
            return False
    elif item.get('type') == 'client_report':
        # The SDK can send a count of transactions omitted by sampling.
        dropped = data.get('discarded_events')
        if not isinstance(dropped, list) or not dropped or not all(
                isinstance(row, dict) and row.get('reason') == 'sample_rate'
                and row.get('category') == 'transaction' for row in dropped):
            return False
    else:
        return False
    route.fulfill(status=200, json={}, headers={'Access-Control-Allow-Origin': '*'})
    return True
