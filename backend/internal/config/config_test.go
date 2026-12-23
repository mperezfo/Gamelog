package config

import "testing"

func TestIGDBCredentialsGoTogether(t *testing.T) {
	tests := []struct {
		id, secret  string
		wantErr     bool
		wantEnabled bool
	}{
		{"", "", false, false},
		{"id", "secret", false, true},
		{"id", "", true, false},
		{"", "secret", true, false},
	}
	for _, test := range tests {
		t.Setenv("GAMELOG_IGDB_CLIENT_ID", test.id)
		t.Setenv("GAMELOG_IGDB_CLIENT_SECRET", test.secret)

		cfg, err := Load("")
		if (err != nil) != test.wantErr {
			t.Errorf("id %q, secret %q: err = %v, want an error: %v", test.id, test.secret, err, test.wantErr)
			continue
		}
		if err == nil && cfg.IGDBEnabled() != test.wantEnabled {
			t.Errorf("id %q, secret %q: IGDBEnabled = %v, want %v", test.id, test.secret, cfg.IGDBEnabled(), test.wantEnabled)
		}
	}
}

func TestIGDBSearchLimit(t *testing.T) {
	tests := []struct {
		value   string
		want    int
		wantErr bool
	}{
		{"", 10, false},
		{"25", 25, false},
		{"1", 1, false},
		{"500", 500, false},
		{"0", 0, true},
		{"501", 0, true},
		{"-3", 0, true},
		{"ten", 0, true},
	}
	for _, test := range tests {
		t.Setenv("GAMELOG_IGDB_SEARCH_LIMIT", test.value)

		cfg, err := Load("")
		if (err != nil) != test.wantErr {
			t.Errorf("%q: err = %v, want an error: %v", test.value, err, test.wantErr)
			continue
		}
		if err == nil && cfg.IGDBSearchLimit != test.want {
			t.Errorf("%q: IGDBSearchLimit = %d, want %d", test.value, cfg.IGDBSearchLimit, test.want)
		}
	}
}

func TestPasswordMinLength(t *testing.T) {
	tests := []struct {
		value   string
		want    int
		wantErr bool
	}{
		{"", 8, false},
		{"12", 12, false},
		{"72", 72, false},
		{"7", 0, true},
		{"73", 0, true},
		{"twelve", 0, true},
	}
	for _, test := range tests {
		t.Setenv("GAMELOG_PASSWORD_MIN_LENGTH", test.value)

		cfg, err := Load("")
		if (err != nil) != test.wantErr {
			t.Errorf("%q: err = %v, want an error: %v", test.value, err, test.wantErr)
			continue
		}
		if err == nil && cfg.PasswordMinLength != test.want {
			t.Errorf("%q: PasswordMinLength = %d, want %d", test.value, cfg.PasswordMinLength, test.want)
		}
	}
}

func TestSteamGridDBKeyIsOptional(t *testing.T) {
	for _, key := range []string{"", "key"} {
		t.Setenv("GAMELOG_STEAMGRIDDB_API_KEY", key)

		cfg, err := Load("")
		if err != nil {
			t.Fatalf("key %q: %v", key, err)
		}
		if want := key != ""; cfg.SteamGridDBEnabled() != want {
			t.Errorf("key %q: SteamGridDBEnabled = %v, want %v", key, cfg.SteamGridDBEnabled(), want)
		}
	}
}

func TestBackupRetention(t *testing.T) {
	cfg, err := Load("")
	if err != nil || cfg.BackupRetention.Enabled() {
		t.Fatalf("by default: enabled = %v, err = %v, want off", cfg.BackupRetention.Enabled(), err)
	}

	t.Setenv("GAMELOG_BACKUP_WEEKLY", "4")
	cfg, err = Load("")
	if err != nil || !cfg.BackupRetention.Enabled() || cfg.BackupRetention.Weekly != 4 || cfg.BackupRetention.Daily != 0 {
		t.Errorf("weekly 4: %+v, err = %v, want only weekly backups, on", cfg, err)
	}

	for _, value := range []string{"-1", "seven"} {
		t.Setenv("GAMELOG_BACKUP_DAILY", value)
		if _, err := Load(""); err == nil {
			t.Errorf("GAMELOG_BACKUP_DAILY=%s loaded, want an error", value)
		}
	}
}

func TestImageMaxSide(t *testing.T) {
	tests := []struct {
		value   string
		want    int
		wantErr bool
	}{
		{"", DefaultImageMaxSide, false},
		{"0", 0, false},
		{"2560", 2560, false},
		{"1200", 1200, false},
		{"1199", 0, true},
		{"-1", 0, true},
		{"4k", 0, true},
	}
	for _, test := range tests {
		t.Setenv("GAMELOG_IMAGE_MAX_SIDE", test.value)

		cfg, err := Load("")
		if (err != nil) != test.wantErr {
			t.Errorf("%q: err = %v, want an error: %v", test.value, err, test.wantErr)
			continue
		}
		if err == nil && cfg.ImageMaxSide != test.want {
			t.Errorf("%q: ImageMaxSide = %d, want %d", test.value, cfg.ImageMaxSide, test.want)
		}
	}
}

func TestDeletedDays(t *testing.T) {
	tests := []struct {
		value   string
		want    int
		wantErr bool
	}{
		{"", DefaultDeletedDays, false},
		{"0", 0, false},
		{"90", 90, false},
		{"-1", 0, true},
		{"a month", 0, true},
	}
	for _, test := range tests {
		t.Setenv("GAMELOG_DELETED_DAYS", test.value)

		cfg, err := Load("")
		if (err != nil) != test.wantErr {
			t.Errorf("%q: err = %v, want an error: %v", test.value, err, test.wantErr)
			continue
		}
		if err == nil && cfg.DeletedDays != test.want {
			t.Errorf("%q: DeletedDays = %d, want %d", test.value, cfg.DeletedDays, test.want)
		}
	}
}

func TestImageMaxSize(t *testing.T) {
	tests := []struct {
		value   string
		want    int64
		wantErr bool
	}{
		{"", DefaultImageMaxSizeMiB << 20, false},
		{"20", 20 << 20, false},
		{"0", 0, true},
		{"-1", 0, true},
		{"8MB", 0, true},
	}
	for _, test := range tests {
		t.Setenv("GAMELOG_IMAGE_MAX_SIZE", test.value)

		cfg, err := Load("")
		if (err != nil) != test.wantErr {
			t.Errorf("%q: err = %v, want an error: %v", test.value, err, test.wantErr)
			continue
		}
		if err == nil && cfg.ImageMaxSize != test.want {
			t.Errorf("%q: ImageMaxSize = %d, want %d", test.value, cfg.ImageMaxSize, test.want)
		}
	}
}

func TestBackupMaxSize(t *testing.T) {
	tests := []struct {
		value   string
		want    int64
		wantErr bool
	}{
		{"", DefaultBackupMaxSizeMiB << 20, false},
		{"0", 0, false},
		{"512", 512 << 20, false},
		{"-1", 0, true},
		{"4G", 0, true},
	}
	for _, test := range tests {
		t.Setenv("GAMELOG_BACKUP_MAX_SIZE", test.value)

		cfg, err := Load("")
		if (err != nil) != test.wantErr {
			t.Errorf("%q: err = %v, want an error: %v", test.value, err, test.wantErr)
			continue
		}
		if err == nil && cfg.BackupMaxSize != test.want {
			t.Errorf("%q: BackupMaxSize = %d, want %d", test.value, cfg.BackupMaxSize, test.want)
		}
	}
}
