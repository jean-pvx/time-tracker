#!/bin/bash
launchctl load ~/Library/LaunchAgents/com.timetracker.hourly.plist
rm ~/Library/LaunchAgents/com.timetracker.resume.plist
launchctl unload ~/Library/LaunchAgents/com.timetracker.resume.plist
