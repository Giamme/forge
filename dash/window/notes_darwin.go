package main

import (
	"context"
	"os/exec"
	"time"

	"github.com/ebitengine/purego/objc"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"
)

// macNotes are the notifications of the bundle that the window runs from, which the system knows by the program's signature
// (sign.go). It asks the person about them once, and keeps what they said in its own settings.
type macNotes struct {
	service *notifications.NotificationService
}

// systemNotes readies them before the program runs: the system hands over a press on an old one as it starts.
func systemNotes(d *desktop) notifier {
	if _, ok := ownBundle(); !ok {
		return nil // it ends a program that asks for them and is no app
	}
	service := notifications.New()
	if err := service.ServiceStartup(context.Background(), application.ServiceOptions{}); err != nil {
		return nil
	}
	service.OnNotificationResponse(func(result notifications.NotificationResult) {
		if result.Error == nil && result.Response.ActionIdentifier == notifications.DefaultActionIdentifier {
			d.notePressed(result.Response.ID, "")
		}
	})
	return macNotes{service}
}

// What the person said, in the system's numbers (UNAuthorizationStatus).
const (
	macUnasked = 0
	macDenied  = 1
)

func (macNotes) may() string {
	said := make(chan int, 1)
	hear := objc.NewBlock(func(_ objc.Block, settings objc.ID) {
		said <- objc.Send[int](settings, objc.RegisterName("authorizationStatus"))
	})
	defer hear.Release()
	send(send(class("UNUserNotificationCenter"), "currentNotificationCenter"), "getNotificationSettingsWithCompletionHandler:", hear)
	select {
	case is := <-said:
		switch is {
		case macUnasked:
			return notesUnasked
		case macDenied:
			return notesDenied
		}
		return notesGranted
	case <-time.After(5 * time.Second):
		return ""
	}
}

// ask waits for the person, for three minutes at most. Who has not answered by then can still do so: may says it the next time.
func (m macNotes) ask() string {
	_, _ = m.service.RequestNotificationAuthorization()
	return m.may()
}

func (m macNotes) show(n note) error {
	return m.service.SendNotification(notifications.NotificationOptions{ID: n.ID, Title: n.Title, Body: n.Body})
}

func (m macNotes) takeBack(id string) { _ = m.service.RemoveDeliveredNotification(id) }

func (macNotes) settings() {
	_ = exec.Command("/usr/bin/open", "x-apple.systempreferences:com.apple.Notifications-Settings.extension?id="+bundleID).Run()
}

func letForward(*application.WebviewWindow, string) {}
