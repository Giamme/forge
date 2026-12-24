package main

import (
	"context"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"
)

// macNotes are the notifications of the bundle that the window runs from. The system asks the person about it once, and keeps
// what they said in its own settings.
type macNotes struct {
	service *notifications.NotificationService
}

// systemNotes readies them before the program runs: the system hands over a press on an old one as it starts.
func systemNotes(pressed func(id string)) notifier {
	if _, ok := ownBundle(); !ok {
		return nil // the system knows who notifies by the bundle
	}
	service := notifications.New()
	if err := service.ServiceStartup(context.Background(), application.ServiceOptions{}); err != nil {
		return nil
	}
	service.OnNotificationResponse(func(result notifications.NotificationResult) {
		if result.Error == nil && result.Response.ActionIdentifier == notifications.DefaultActionIdentifier {
			pressed(result.Response.ID)
		}
	})
	return macNotes{service}
}

func (m macNotes) may() string {
	if granted, err := m.service.CheckNotificationAuthorization(); err != nil || !granted {
		return notesUnasked // or refused: the system says which when it is asked
	}
	return notesGranted
}

func (m macNotes) ask() string {
	if granted, err := m.service.RequestNotificationAuthorization(); err != nil || !granted {
		return notesDenied
	}
	return notesGranted
}

func (m macNotes) show(n note) error {
	return m.service.SendNotification(notifications.NotificationOptions{ID: n.ID, Title: n.Title, Body: n.Body})
}

func (m macNotes) takeBack(id string) { _ = m.service.RemoveDeliveredNotification(id) }
