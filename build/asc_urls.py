"""מעדכן את כתובות האתר של האפליקציה ב-App Store Connect בלי להגיש גרסה חדשה.
אפל מאפשרת לשנות Marketing URL ו-Support URL גם כשהגרסה כבר באוויר.
צריך את זה בשביל AdMob: הוא סורק את app-ads.txt בדומיין של "אתר המפתח" שמופיע בדף החנות.
סביבה: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8, ואופציונלי MARKETING_URL / SUPPORT_URL.
"""
import json, os, sys, time
import jwt, requests
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from p8 import normalize

API = 'https://api.appstoreconnect.apple.com'
BUNDLE = 'com.sapirproductions.nahesh'
MARKETING = os.environ.get('MARKETING_URL') or 'https://sapirfamily.co.il/nahesh'
SUPPORT = os.environ.get('SUPPORT_URL') or 'https://sapirfamily.co.il/contact.html'


def token():
    now = int(time.time())
    return jwt.encode({'iss': os.environ['ASC_ISSUER_ID'], 'iat': now, 'exp': now + 1100, 'aud': 'appstoreconnect-v1'},
                      normalize(os.environ['ASC_KEY_P8']), algorithm='ES256',
                      headers={'kid': os.environ['ASC_KEY_ID'], 'typ': 'JWT'})


def call(method, path, body=None):
    url = path if path.startswith('http') else API + (path if path.startswith('/v') else '/v1' + path)
    r = requests.request(method, url, headers={'Authorization': 'Bearer ' + token(), 'Content-Type': 'application/json'},
                         data=json.dumps(body) if body is not None else None, timeout=120)
    if r.status_code >= 300:
        raise SystemExit(f'{method} {path} -> {r.status_code}: {r.text[:2000]}')
    return r.json() if r.text else {}


app = call('GET', f'/apps?filter[bundleId]={BUNDLE}')['data'][0]
print('app', app['id'], app['attributes']['name'])

versions = call('GET', f"/apps/{app['id']}/appStoreVersions?limit=5")['data']
changed = 0
for v in versions:
    state = v['attributes'].get('appStoreState') or v['attributes'].get('appVersionState')
    locs = call('GET', f"/appStoreVersions/{v['id']}/appStoreVersionLocalizations")['data']
    for loc in locs:
        try:
            call('PATCH', f"/appStoreVersionLocalizations/{loc['id']}",
                 {'data': {'type': 'appStoreVersionLocalizations', 'id': loc['id'],
                           'attributes': {'marketingUrl': MARKETING, 'supportUrl': SUPPORT}}})
            print(f"  {v['attributes']['versionString']} ({state}) {loc['attributes']['locale']}: updated")
            changed += 1
        except SystemExit as e:
            print(f"  {v['attributes']['versionString']} ({state}) {loc['attributes']['locale']}: {e}")

print('marketing', MARKETING)
print('support  ', SUPPORT)
print('localizations updated:', changed)
if not changed:
    raise SystemExit('nothing was updated')
