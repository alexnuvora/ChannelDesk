# Oracle browser worker — first release

Private read-only ChannelDesk inspection service, not a general automation or Facebook group posting service. Reuses the existing installed Python/Playwright and Chromium runtime read-only. All new application state is isolated. One job at a time; desktop 1440×900 or mobile 390×844. The browser runs only for an inspection and closes afterwards. Persistent browser state is private to the dedicated Linux user. No sign-in bootstrap is implemented: authenticated tests and remote ChatGPT integration remain blocked until a separately reviewed access and sign-in flow exists.

## Deployment prerequisites

An authorised Oracle SSH administrator must review and run these commands from a checked-out release. Do not put SSH keys in the repository, change Vorlen services, expose a port, or share the Vorlen worker's profile. Confirm free memory, current runtime paths and host network isolation first. If the host lacks enough RAM, stop instead of disabling other services.

    free -h
    test -x /opt/vorlen-session-venv/bin/python
    test -d /opt/vorlen-session-browsers
    python3 -m unittest discover -s oracle-browser -p 'test_*.py'
    sudo useradd --system --no-create-home --home-dir /var/lib/channeldesk-browser --shell /usr/sbin/nologin channeldesk-browser
    sudo install -d -o root -g root -m 0755 /opt/channeldesk-browser
    sudo install -o root -g root -m 0644 oracle-browser/worker.py oracle-browser/client.py /opt/channeldesk-browser/
    sudo install -o root -g root -m 0644 oracle-browser/channeldesk-browser.service /etc/systemd/system/channeldesk-browser.service
    sudo systemctl daemon-reload
    sudo systemctl start channeldesk-browser
    sudo -u channeldesk-browser /opt/vorlen-session-venv/bin/python /opt/channeldesk-browser/client.py health
    sudo -u channeldesk-browser /opt/vorlen-session-venv/bin/python /opt/channeldesk-browser/client.py inspect --viewport desktop
    sudo -u channeldesk-browser /opt/vorlen-session-venv/bin/python /opt/channeldesk-browser/client.py inspect --viewport mobile
    sudo systemctl status channeldesk-browser --no-pager

Enable on reboot only after both browser tests succeed and resource limits and network filtering are verified:

    sudo systemctl enable channeldesk-browser

The inspection returns HTTP status, resulting path, viewport size and overflow. Optional --screenshot writes a new file accessible only to the executing user if a private directory is used. Do not upload screenshots of sensitive pages into public CI logs. Health only checks executable presence; actual browser launch is verified by inspect. If a systemd/AppArmor sandbox error occurs, investigate rather than disabling Chromium sandboxing. IP filtering depends on systemd/cgroup BPF support; verify enforcement before using the service. No TCP listener or externally callable MCP endpoint is included.

## Stop/rollback

    sudo systemctl disable --now channeldesk-browser

This does not touch the existing Vorlen worker. Retain the private state directory unless explicitly authorised to remove it.
