"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { DEPARTMENTS } from "@/lib/utils";

type AlumniForm = {
  fullName: string;
  phone: string;
  graduationYear: number;
  department: string;
  currentCompany: string;
  jobTitle: string;
  location: string;
  bio: string;
  linkedinUrl: string;
  visibility: string;
};

type StudentForm = {
  fullName: string;
  phone: string;
  department: string;
  enrollmentYear: number;
  bio: string;
};

type UserData = {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: string;
  alumniProfile: {
    graduationYear: number;
    department: string;
    currentCompany: string | null;
    jobTitle: string | null;
    location: string | null;
    bio: string | null;
    linkedinUrl: string | null;
    visibility: string;
  } | null;
  studentProfile: {
    department: string;
    enrollmentYear: number;
    bio: string | null;
  } | null;
};

// Admin accounts have no alumni or student profile, only a name and phone
type BaseForm = {
  fullName: string;
  phone: string;
};

// What a failed request says, or a fallback when the reply has no JSON body
async function errorFrom(res: Response, fallback: string): Promise<string> {
  const data: { error?: unknown } = await res.json().catch(() => ({}));
  return typeof data.error === "string" ? data.error : fallback;
}

export function ProfileForm({ user }: { user: UserData }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState({ text: "", ok: true });
  const [passwordMsg, setPasswordMsg] = useState({ text: "", ok: true });
  const [passwordLoading, setPasswordLoading] = useState(false);

  const [alumniForm, setAlumniForm] = useState<AlumniForm | null>(
    user.alumniProfile
      ? {
          fullName: user.fullName,
          phone: user.phone ?? "",
          graduationYear: user.alumniProfile.graduationYear,
          department: user.alumniProfile.department,
          currentCompany: user.alumniProfile.currentCompany ?? "",
          jobTitle: user.alumniProfile.jobTitle ?? "",
          location: user.alumniProfile.location ?? "",
          bio: user.alumniProfile.bio ?? "",
          linkedinUrl: user.alumniProfile.linkedinUrl ?? "",
          visibility: user.alumniProfile.visibility,
        }
      : null
  );

  const [studentForm, setStudentForm] = useState<StudentForm | null>(
    user.studentProfile
      ? {
          fullName: user.fullName,
          phone: user.phone ?? "",
          department: user.studentProfile.department,
          enrollmentYear: user.studentProfile.enrollmentYear,
          bio: user.studentProfile.bio ?? "",
        }
      : null
  );

  const [baseForm, setBaseForm] = useState<BaseForm | null>(
    user.alumniProfile || user.studentProfile ? null : { fullName: user.fullName, phone: user.phone ?? "" }
  );

  const [passwords, setPasswords] = useState({ current: "", next: "" });

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMessage({ text: "", ok: true });
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(alumniForm ?? studentForm ?? baseForm),
      });
      if (!res.ok) {
        setMessage({ text: await errorFrom(res, "Your profile wasn't saved. Try again."), ok: false });
        return;
      }
      setMessage({ text: "Profile updated.", ok: true });
      router.refresh();
    } catch {
      setMessage({ text: "Couldn't reach the server. Try again.", ok: false });
    } finally {
      setLoading(false);
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPasswordLoading(true);
    setPasswordMsg({ text: "", ok: true });
    try {
      const res = await fetch("/api/profile/password", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(passwords),
      });
      if (!res.ok) {
        setPasswordMsg({ text: await errorFrom(res, "Your password wasn't changed. Try again."), ok: false });
        return;
      }
      setPasswordMsg({ text: "Password changed.", ok: true });
      setPasswords({ current: "", next: "" });
    } catch {
      setPasswordMsg({ text: "Couldn't reach the server. Try again.", ok: false });
    } finally {
      setPasswordLoading(false);
    }
  }

  const form = alumniForm ?? studentForm ?? baseForm;

  return (
    <div className="space-y-16 mt-10">
      <form onSubmit={saveProfile} className="space-y-8 pb-16 border-b border-navy/[0.08]">
          {form && (
            <>
              <Input
                label="Full name"
                autoComplete="name"
                value={form.fullName}
                onChange={(e) => {
                  const val = e.target.value;
                  if (alumniForm) setAlumniForm({ ...alumniForm, fullName: val });
                  if (studentForm) setStudentForm({ ...studentForm, fullName: val });
                  if (baseForm) setBaseForm({ ...baseForm, fullName: val });
                }}
              />
              <Input label="Email" value={user.email} disabled />
              <Input
                label="Phone"
                type="tel"
                autoComplete="tel"
                value={form.phone}
                onChange={(e) => {
                  const val = e.target.value;
                  if (alumniForm) setAlumniForm({ ...alumniForm, phone: val });
                  if (studentForm) setStudentForm({ ...studentForm, phone: val });
                  if (baseForm) setBaseForm({ ...baseForm, phone: val });
                }}
              />
            </>
          )}

          {alumniForm && (
            <>
              <Input
                label="Graduation year"
                type="number"
                value={alumniForm.graduationYear}
                onChange={(e) =>
                  setAlumniForm({ ...alumniForm, graduationYear: parseInt(e.target.value) })
                }
              />
              <Select
                label="Department"
                value={alumniForm.department}
                onChange={(e) => setAlumniForm({ ...alumniForm, department: e.target.value })}
              >
                {DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
              <Input
                label="Current company"
                value={alumniForm.currentCompany}
                onChange={(e) => setAlumniForm({ ...alumniForm, currentCompany: e.target.value })}
              />
              <Input
                label="Job title"
                value={alumniForm.jobTitle}
                onChange={(e) => setAlumniForm({ ...alumniForm, jobTitle: e.target.value })}
              />
              <Input
                label="Location"
                value={alumniForm.location}
                onChange={(e) => setAlumniForm({ ...alumniForm, location: e.target.value })}
              />
              <Input
                label="LinkedIn URL"
                type="url"
                placeholder="https://www.linkedin.com/in/your-name"
                value={alumniForm.linkedinUrl}
                onChange={(e) => setAlumniForm({ ...alumniForm, linkedinUrl: e.target.value })}
              />
              <Textarea
                label="Bio"
                value={alumniForm.bio}
                onChange={(e) => setAlumniForm({ ...alumniForm, bio: e.target.value })}
              />
              <Select
                label="Profile visibility"
                value={alumniForm.visibility}
                onChange={(e) => setAlumniForm({ ...alumniForm, visibility: e.target.value })}
              >
                <option value="PUBLIC">Public</option>
                <option value="ALUMNI_ONLY">Alumni only</option>
                <option value="CONNECTIONS_ONLY">Connections only</option>
                <option value="PRIVATE">Private</option>
              </Select>
            </>
          )}

          {studentForm && (
            <>
              <Select
                label="Department"
                value={studentForm.department}
                onChange={(e) => setStudentForm({ ...studentForm, department: e.target.value })}
              >
                {DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
              <Input
                label="Enrollment year"
                type="number"
                value={studentForm.enrollmentYear}
                onChange={(e) =>
                  setStudentForm({ ...studentForm, enrollmentYear: parseInt(e.target.value) })
                }
              />
              <Textarea
                label="Bio"
                value={studentForm.bio}
                onChange={(e) => setStudentForm({ ...studentForm, bio: e.target.value })}
              />
            </>
          )}

          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <Button type="submit" disabled={loading} aria-busy={loading}>
              {loading ? "Saving…" : "Save changes"}
            </Button>
            {/* Always in the page, so screen readers announce each new message */}
            <p role="status" className={message.ok ? "text-[0.9375rem] text-navy font-medium" : "text-[0.9375rem] text-red"}>
              {message.text}
            </p>
          </div>
        </form>

      <div>
        <h2 className="font-display text-base text-navy mb-8">Change password</h2>
        <form onSubmit={changePassword} className="space-y-8">
          <Input
            label="Current password"
            type="password"
            autoComplete="current-password"
            value={passwords.current}
            onChange={(e) => setPasswords((p) => ({ ...p, current: e.target.value }))}
            required
          />
          <Input
            label="New password"
            type="password"
            autoComplete="new-password"
            value={passwords.next}
            onChange={(e) => setPasswords((p) => ({ ...p, next: e.target.value }))}
            minLength={8}
            required
          />
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <Button type="submit" disabled={passwordLoading} aria-busy={passwordLoading}>
              {passwordLoading ? "Changing…" : "Change password"}
            </Button>
            <p role="status" className={passwordMsg.ok ? "text-[0.9375rem] text-navy font-medium" : "text-[0.9375rem] text-red"}>
              {passwordMsg.text}
            </p>
          </div>
        </form>
      </div>
    </div>
  );
}
