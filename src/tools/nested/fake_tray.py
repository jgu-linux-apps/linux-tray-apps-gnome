#!/usr/bin/env python3
"""Fake tray apps for the nested test shell: plain StatusNotifierItems over Gio (no GTK).
Each has an empty com.canonical.dbusmenu at /MenuBar (AppIndicators shows only items with a
menu path, and drops items whose menu does not answer), so a click on them means Activate.
Each item: Activate / SecondaryActivate write a line to the log; org.jgu.FakeTray.SetIcon
on the control name changes an item's icon. Usage: fake_tray.py LOGFILE id:icon[:title] ..."""
import sys
from gi.repository import Gio, GLib

SNI_XML = """<node><interface name="org.kde.StatusNotifierItem">
<property name="Category" type="s" access="read"/><property name="Id" type="s" access="read"/>
<property name="Title" type="s" access="read"/><property name="Status" type="s" access="read"/>
<property name="IconName" type="s" access="read"/><property name="IconThemePath" type="s" access="read"/>
<property name="AttentionIconName" type="s" access="read"/>
<property name="IconPixmap" type="a(iiay)" access="read"/>
<property name="ToolTip" type="(sa(iiay)ss)" access="read"/>
<property name="Menu" type="o" access="read"/><property name="ItemIsMenu" type="b" access="read"/>
<method name="Activate"><arg type="i" direction="in"/><arg type="i" direction="in"/></method>
<method name="SecondaryActivate"><arg type="i" direction="in"/><arg type="i" direction="in"/></method>
<method name="ContextMenu"><arg type="i" direction="in"/><arg type="i" direction="in"/></method>
<method name="Scroll"><arg type="i" direction="in"/><arg type="s" direction="in"/></method>
<signal name="NewIcon"/><signal name="NewStatus"><arg type="s"/></signal><signal name="NewTitle"/>
</interface></node>"""
MENU_XML = """<node><interface name="com.canonical.dbusmenu">
<property name="Version" type="u" access="read"/><property name="Status" type="s" access="read"/>
<property name="TextDirection" type="s" access="read"/><property name="IconThemePath" type="as" access="read"/>
<method name="GetLayout"><arg type="i" direction="in"/><arg type="i" direction="in"/><arg type="as" direction="in"/>
<arg type="u" direction="out"/><arg type="(ia{sv}av)" direction="out"/></method>
<method name="GetGroupProperties"><arg type="ai" direction="in"/><arg type="as" direction="in"/>
<arg type="a(ia{sv})" direction="out"/></method>
<method name="GetProperty"><arg type="i" direction="in"/><arg type="s" direction="in"/><arg type="v" direction="out"/></method>
<method name="Event"><arg type="i" direction="in"/><arg type="s" direction="in"/><arg type="v" direction="in"/><arg type="u" direction="in"/></method>
<method name="EventGroup"><arg type="a(isvu)" direction="in"/><arg type="ai" direction="out"/></method>
<method name="AboutToShow"><arg type="i" direction="in"/><arg type="b" direction="out"/></method>
<method name="AboutToShowGroup"><arg type="ai" direction="in"/><arg type="ai" direction="out"/><arg type="ai" direction="out"/></method>
<signal name="LayoutUpdated"><arg type="u"/><arg type="i"/></signal>
</interface></node>"""


def menu_call(conn, sender, path, iface, method, params, inv):
    if method == "GetLayout":
        inv.return_value(GLib.Variant("(u(ia{sv}av))", (1, (0, {"children-display": GLib.Variant("s", "submenu")}, []))))
    elif method == "GetGroupProperties":
        inv.return_value(GLib.Variant("(a(ia{sv}))", ([],)))
    elif method == "GetProperty":
        inv.return_value(GLib.Variant("(v)", (GLib.Variant("s", ""),)))
    elif method == "AboutToShow":
        inv.return_value(GLib.Variant("(b)", (False,)))
    elif method == "EventGroup":
        inv.return_value(GLib.Variant("(ai)", ([],)))
    elif method == "AboutToShowGroup":
        inv.return_value(GLib.Variant("(aiai)", ([], [])))
    else:
        inv.return_value(None)


def menu_prop(conn, sender, path, iface, prop):
    return {"Version": GLib.Variant("u", 3), "Status": GLib.Variant("s", "normal"),
            "TextDirection": GLib.Variant("s", "ltr"), "IconThemePath": GLib.Variant("as", [])}.get(prop)


CTL_XML = """<node><interface name="org.jgu.FakeTray">
<method name="SetIcon"><arg type="s" direction="in"/><arg type="s" direction="in"/></method>
<method name="SetStatus"><arg type="s" direction="in"/><arg type="s" direction="in"/></method>
</interface></node>"""

log_path = sys.argv[1]
items = {}


def log(line):
    with open(log_path, "a") as f:
        f.write(line + "\n")


class Item:
    def __init__(self, conn, sid, icon, title):
        self.conn, self.id, self.icon, self.title, self.status = conn, sid, icon, title, "Active"
        self.path = "/StatusNotifierItem"
        self.name = None

    def pixmap(self):
        """an icon "pixmap:RRGGBB" is drawn as a 16x16 picture of that colour, with no icon name"""
        if not self.icon.startswith("pixmap:"):
            return []
        rgb = bytes.fromhex(self.icon[7:])
        return [(16, 16, (bytes([255]) + rgb) * 256)]

    def get(self, prop):
        named = "" if self.icon.startswith("pixmap:") else self.icon
        # a title "~Name" mimics Electron: empty Title, the name only in the ToolTip
        electron = self.title.startswith("~")
        name = self.title[1:] if electron else self.title
        return {
            "Category": GLib.Variant("s", "ApplicationStatus"), "Id": GLib.Variant("s", self.id),
            "Title": GLib.Variant("s", "" if electron else name),
            "ToolTip": GLib.Variant("(sa(iiay)ss)", ("", [], name, "")), "Status": GLib.Variant("s", self.status),
            "IconName": GLib.Variant("s", named), "IconThemePath": GLib.Variant("s", ""),
            "AttentionIconName": GLib.Variant("s", ""), "IconPixmap": GLib.Variant("a(iiay)", self.pixmap()),
            "Menu": GLib.Variant("o", "/MenuBar"), "ItemIsMenu": GLib.Variant("b", False),
        }.get(prop)

    def call(self, conn, sender, path, iface, method, params, inv):
        log(f"{self.id} {method}")
        inv.return_value(None)

    def emit(self, signal, params=None):
        self.conn.emit_signal(None, self.path, "org.kde.StatusNotifierItem", signal, params)
        # properties-changed too, for hosts that watch that instead
        self.conn.emit_signal(None, self.path, "org.freedesktop.DBus.Properties", "PropertiesChanged",
                              GLib.Variant("(sa{sv}as)", ("org.kde.StatusNotifierItem",
                                                          {"IconName": GLib.Variant("s", "" if self.icon.startswith("pixmap:") else self.icon),
                                                           "Status": GLib.Variant("s", self.status)}, [])))


def register(item):
    Gio.bus_get_sync(Gio.BusType.SESSION, None).call_sync(
        "org.kde.StatusNotifierWatcher", "/StatusNotifierWatcher", "org.kde.StatusNotifierWatcher",
        "RegisterStatusNotifierItem", GLib.Variant("(s)", (item.name,)), None, 0, 5000, None)
    log(f"{item.id} registered as {item.name}")


def start_item(spec):
    parts = spec.split(":")
    if len(parts) > 2 and parts[1] == "pixmap":  # "id:pixmap:RRGGBB:Title"
        parts[1:3] = [f"pixmap:{parts[2]}"]
    sid, icon = parts[0], parts[1]
    title = parts[2] if len(parts) > 2 else sid
    conn = Gio.DBusConnection.new_for_address_sync(
        Gio.dbus_address_get_for_bus_sync(Gio.BusType.SESSION, None),
        Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, None, None)
    item = Item(conn, sid, icon, title)
    item.name = conn.get_unique_name()
    info = Gio.DBusNodeInfo.new_for_xml(SNI_XML).interfaces[0]
    conn.register_object(item.path, info, item.call, lambda c, s, p, i, prop: item.get(prop), None)
    conn.register_object("/MenuBar", Gio.DBusNodeInfo.new_for_xml(MENU_XML).interfaces[0], menu_call, menu_prop, None)
    items[sid] = item
    register(item)


def ctl_call(conn, sender, path, iface, method, params, inv):
    sid, value = params.unpack()
    item = items[sid]
    if method == "SetIcon":
        item.icon = value
        item.emit("NewIcon")
    else:
        item.status = value
        item.emit("NewStatus", GLib.Variant("(s)", (value,)))
    log(f"{sid} {method} {value}")
    inv.return_value(None)


def main():
    bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
    info = Gio.DBusNodeInfo.new_for_xml(CTL_XML).interfaces[0]
    bus.register_object("/org/jgu/FakeTray", info, ctl_call, None, None)
    Gio.bus_own_name_on_connection(bus, "org.jgu.FakeTray", 0, None, None)
    for spec in sys.argv[2:]:
        start_item(spec)

    # like real apps: register again whenever a (new) watcher appears
    def on_watcher(conn, name, owner):
        for item in items.values():
            try:
                register(item)
            except GLib.Error as e:
                log(f"{item.id} register failed: {e.message}")
    Gio.bus_watch_name(Gio.BusType.SESSION, "org.kde.StatusNotifierWatcher", 0, on_watcher, None)
    GLib.MainLoop().run()


main()
