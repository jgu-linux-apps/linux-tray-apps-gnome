#!/usr/bin/env python3
"""A real Ayatana AppIndicator with a menu (like the JGu Python apps), for the nested test shell."""
import sys
import gi
gi.require_version("Gtk", "3.0")
gi.require_version("AyatanaAppIndicator3", "0.1")
from gi.repository import Gtk, AyatanaAppIndicator3 as AI

log_path = sys.argv[1]
ind = AI.Indicator.new("fake-menu", "preferences-system", AI.IndicatorCategory.APPLICATION_STATUS)
ind.set_title("Menu App")
ind.set_status(AI.IndicatorStatus.ACTIVE)
menu = Gtk.Menu()
for label in ("Show window", "Pause sync", "Quit"):
    item = Gtk.MenuItem(label=label)
    item.connect("activate", lambda w, l=label: open(log_path, "a").write(f"fake-menu clicked {l}\n"))
    menu.append(item)
menu.show_all()
ind.set_menu(menu)
open(log_path, "a").write("fake-menu started\n")
Gtk.main()
