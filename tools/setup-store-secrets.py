"""Set Crossmath repository secrets from the owner's terminal. Never print secret values."""

import argparse
import base64
import getpass
import hashlib
import os
import re
import shutil
import subprocess
import warnings
from pathlib import Path


REPO = 'DanilaH/crossmath-game'
ALIAS = 'crossmath-release'
SIGNING = ('ANDROID_RELEASE_KEYSTORE_BASE64', 'ANDROID_RELEASE_STORE_PASSWORD',
           'ANDROID_RELEASE_KEY_ALIAS', 'ANDROID_RELEASE_KEY_PASSWORD')
SERVICES = {
    'APPMETRICA_API_KEY': r'[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}',
    'YANDEX_BANNER_AD_UNIT_ID': r'R-M-[0-9]+-[0-9]+',
    'YANDEX_INTERSTITIAL_AD_UNIT_ID': r'R-M-[0-9]+-[0-9]+',
    'YANDEX_REWARDED_AD_UNIT_ID': r'R-M-[0-9]+-[0-9]+',
}


def check_services(values):
    invalid = [name for name, pattern in SERVICES.items() if not re.fullmatch(pattern, values.get(name, ''))]
    if invalid:
        raise ValueError('Invalid production service secrets: ' + ', '.join(invalid))
    if len({values[name] for name in SERVICES if name.endswith('_AD_UNIT_ID')}) != 3:
        raise ValueError('Banner, interstitial, and rewarded require three distinct placement IDs.')


def github(*args, payload=None):
    result = subprocess.run(['gh', 'secret', *args, '--repo', REPO], input=payload,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    if result.returncode:
        raise ValueError(f'GitHub could not {args[0]} {args[1] if args[0] == "set" else "Actions secrets"}. '
                         'Check gh authentication and repository secret permissions.')
    return result.stdout.decode()


def signing_values(path, existing):
    if not path.is_file() and existing:
        raise ValueError('Signing secrets already exist. Use the original Crossmath keystore to complete them.')
    password = getpass.getpass('Crossmath keystore password: ')
    if not path.is_file():
        if len(password) < 6 or password != getpass.getpass('Repeat the new keystore password: '):
            raise ValueError('Use a matching password of at least six characters, as required by keytool.')
    env = {**os.environ, 'CROSSMATH_SETUP_STOREPASS': password}
    keytool = ['keytool', '-storetype', 'PKCS12', '-keystore', str(path),
               '-storepass:env', 'CROSSMATH_SETUP_STOREPASS', '-alias', ALIAS]
    if not path.is_file():
        # Refuse to create a second key in an existing directory, even after interrupted generation.
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=False)
        try:
            subprocess.run(keytool + ['-genkeypair', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000',
                                     '-dname', 'CN=Crossmath Release', '-noprompt'], env=env, check=True)
        except (OSError, subprocess.CalledProcessError):
            if not any(path.parent.iterdir()):
                path.parent.rmdir()
            raise
        path.chmod(0o600)
    cert = subprocess.check_output(keytool + ['-exportcert'], env=env)
    print('Public certificate SHA-256:', hashlib.sha256(cert).hexdigest())
    print('Back up your keystore separately:', path)
    return dict(zip(SIGNING, (base64.b64encode(path.read_bytes()), password.encode(),
                              ALIAS.encode(), password.encode()), strict=True))


def seed_signing_and_services(path):
    if any((directory / '.git').exists() for directory in path.parents):
        raise ValueError('Keep the private signer outside Git checkouts.')
    if not shutil.which('gh') or not shutil.which('keytool'):
        raise ValueError('GitHub CLI and Java keytool must be available in the terminal.')
    existing = set(github('list', '--json', 'name', '--jq', '.[].name').splitlines())
    missing_signing = [name for name in SIGNING if name not in existing]
    if missing_signing and set(SIGNING) & existing and not path.is_file():
        raise ValueError('GitHub already has some signing secrets. The original local keystore is required.')
    values = {name: getpass.getpass(f'{name}: ').strip() for name in SERVICES if name not in existing}
    for name, value in values.items():
        if not re.fullmatch(SERVICES[name], value):
            raise ValueError('Missing or invalid value for ' + name)
    ad_ids = [value for name, value in values.items() if name.endswith('_AD_UNIT_ID')]
    if len(set(ad_ids)) != len(ad_ids):
        raise ValueError('Use different Yandex IDs for each ad format.')
    if missing_signing:
        signer = signing_values(path, set(SIGNING) & existing)
        for name in missing_signing:
            github('set', name, payload=signer[name])
    for name, value in values.items():
        github('set', name, payload=value.encode())
    uploaded = set(github('list', '--json', 'name', '--jq', '.[].name').splitlines())
    missing = (set(SIGNING) | SERVICES.keys()) - uploaded
    if missing:
        raise ValueError('GitHub did not list: ' + ', '.join(sorted(missing)))
    print(f'All eight secret names are present on {REPO}.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Validate CI environment without creating or uploading keys.')
    parser.add_argument('--keystore', type=Path, default=Path.home() / '.crossmath-signing' / 'release.p12',
                        help='Existing local Crossmath signer, or first-release destination in a new private directory.')
    args = parser.parse_args()
    warnings.filterwarnings('error', category=getpass.GetPassWarning)
    try:
        if args.check:
            missing = [name for name in (*SIGNING, *SERVICES) if not os.environ.get(name, '').strip()]
            if missing:
                raise ValueError('Missing production secrets: ' + ', '.join(missing))
            check_services(os.environ)
            print('Production secret presence and service formats verified.')
        else:
            seed_signing_and_services(args.keystore.expanduser().resolve())
    except (ValueError, OSError, getpass.GetPassWarning, subprocess.CalledProcessError) as error:
        parser.exit(1, f'{error}\n')


if __name__ == '__main__':
    main()
