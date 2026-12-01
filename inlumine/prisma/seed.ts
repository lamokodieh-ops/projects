import { PrismaClient, Role, type NotificationType, type OpportunityStatus, type OpportunityType } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();
const hash = (pw: string) => bcrypt.hash(pw, 12);

// Everything is dated relative to the moment the seed runs, so the demo never looks stale
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number, hours = 0) => new Date(Date.now() - days * DAY - hours * 60 * 60 * 1000);
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY);

type AlumnusSeed = {
  name: string;
  email: string;
  year: number;
  dept: string;
  company: string;
  title: string;
  industry: string;
  location: string;
  verified: boolean;
  bio: string;
  joined: number; // days ago
};

// Made-up people. Employers are real places so the directory reads like a real network.
const alumniData: AlumnusSeed[] = [
  { name: "Kwabena Owusu", email: "kwabena@example.com", year: 2014, dept: "General Science", company: "Google", title: "Software Engineer", industry: "Technology", location: "Accra", verified: true, bio: "I write backend code at Google in Accra. Ask me about getting into software from General Science.", joined: 400 },
  { name: "Abena Serwaa", email: "abena@example.com", year: 2012, dept: "General Arts", company: "Deloitte", title: "Consultant", industry: "Consulting", location: "London", verified: true, bio: "Strategy consultant in London. Happy to read CVs for anyone applying to consulting.", joined: 380 },
  { name: "Yaw Boateng", email: "yaw@example.com", year: 2018, dept: "Business", company: "MTN Ghana", title: "Product Manager", industry: "Telecoms", location: "Accra", verified: true, bio: "I look after mobile money products at MTN.", joined: 300 },
  { name: "Efua Adom", email: "efua@example.com", year: 2016, dept: "General Science", company: "Korle Bu Teaching Hospital", title: "Resident Doctor", industry: "Health", location: "Accra", verified: false, bio: "Paediatrics resident at Korle Bu.", joined: 6 },
  { name: "Kojo Asante", email: "kojo@example.com", year: 2010, dept: "General Science", company: "Kojo Asante Ventures", title: "Founder", industry: "Agribusiness", location: "Kumasi", verified: true, bio: "I run a poultry and feed business in Kumasi. Always up for a chat with young founders.", joined: 350 },
  { name: "Nana Ama Agyeman", email: "nanaama@example.com", year: 2008, dept: "General Science", company: "Ecobank Ghana", title: "Head of Data", industry: "Banking", location: "Accra", verified: true, bio: "I lead the data team at Ecobank Ghana. We hire analysts every year.", joined: 330 },
  { name: "Kwame Asiedu", email: "kwame@example.com", year: 2005, dept: "General Science", company: "University of Ghana", title: "Senior Lecturer in Physics", industry: "Education", location: "Legon", verified: true, bio: "I teach physics up the road at the University of Ghana.", joined: 320 },
  { name: "Akua Nyarko", email: "akua@example.com", year: 2015, dept: "Business", company: "Stanbic Bank Ghana", title: "Relationship Manager", industry: "Banking", location: "Accra", verified: true, bio: "Corporate banking at Stanbic. I mentor final-year Business students.", joined: 260 },
  { name: "Selorm Kpodo", email: "selorm@example.com", year: 2017, dept: "General Science", company: "Hubtel", title: "Backend Engineer", industry: "Technology", location: "Accra", verified: true, bio: "I build payment systems at Hubtel. Happy to review code for students learning to program.", joined: 240 },
  { name: "Edem Agbeko", email: "edem@example.com", year: 2013, dept: "General Science", company: "Microsoft", title: "Program Manager", industry: "Technology", location: "Nairobi", verified: true, bio: "Program manager at Microsoft's Africa Development Centre.", joined: 230 },
  { name: "Ibrahim Issah", email: "ibrahim@example.com", year: 2011, dept: "General Science", company: "Tullow Oil", title: "Reservoir Engineer", industry: "Energy", location: "Takoradi", verified: true, bio: "Reservoir engineer in Takoradi. Ask me about petroleum engineering at KNUST.", joined: 220 },
  { name: "Afua Badu", email: "afua@example.com", year: 2019, dept: "Visual Arts", company: "Ogilvy Africa", title: "Designer", industry: "Media", location: "Accra", verified: false, bio: "Brand designer. Visual Arts class of 2019.", joined: 3 },
  { name: "Kwesi Ansah", email: "kwesi@example.com", year: 2009, dept: "General Science", company: "NHS", title: "Cardiology Registrar", industry: "Health", location: "Manchester", verified: true, bio: "Cardiology registrar in Manchester. I help Ghanaian doctors with the UK licensing exams.", joined: 210 },
  { name: "Esi Quaye", email: "esi@example.com", year: 2014, dept: "Business", company: "KPMG Ghana", title: "Audit Manager", industry: "Consulting", location: "Accra", verified: true, bio: "Audit manager at KPMG. Our graduate trainee programme opens every January.", joined: 200 },
  { name: "Kwaku Amponsah", email: "kwaku@example.com", year: 2020, dept: "General Science", company: "Massachusetts Institute of Technology", title: "PhD Student", industry: "Education", location: "Boston", verified: true, bio: "PhD student in mechanical engineering. I answer questions about applying to US schools.", joined: 190 },
  { name: "Adwoa Tetteh", email: "adwoa@example.com", year: 2016, dept: "General Arts", company: "Citi FM", title: "Producer", industry: "Media", location: "Accra", verified: true, bio: "Radio producer. I run a careers segment on Fridays.", joined: 180 },
  { name: "Yaa Frimpong", email: "yaa@example.com", year: 2018, dept: "Home Economics", company: "Kempinski Hotel Gold Coast City", title: "Events Manager", industry: "Hospitality", location: "Accra", verified: true, bio: "I plan events for a living, so I end up planning our class reunions too.", joined: 170 },
  { name: "Daniel Lamptey", email: "daniel.lamptey@example.com", year: 2007, dept: "General Arts", company: "Lamptey & Co.", title: "Partner", industry: "Law", location: "Accra", verified: true, bio: "Commercial lawyer. I take two Ɔdadeɛ interns every summer.", joined: 160 },
  { name: "Michael Nartey", email: "michael@example.com", year: 2003, dept: "General Science", company: "Shell", title: "Engineering Manager", industry: "Energy", location: "Lagos", verified: true, bio: "Engineering manager in Lagos. Class of 2003.", joined: 150 },
  { name: "Rita Amegashie", email: "rita@example.com", year: 2012, dept: "General Science", company: "Pfizer", title: "Research Scientist", industry: "Health", location: "New York", verified: true, bio: "Vaccine research in New York.", joined: 140 },
  { name: "Kofi Adjei", email: "kofi.adjei@example.com", year: 2015, dept: "General Agriculture", company: "Ghana Cocoa Board", title: "Agronomist", industry: "Agriculture", location: "Kumasi", verified: true, bio: "Agronomist with Cocobod. Agric students, you have more options than you think.", joined: 130 },
  { name: "Fiifi Arthur", email: "fiifi@example.com", year: 2016, dept: "Business", company: "Flutterwave", title: "Growth Lead", industry: "Fintech", location: "Lagos", verified: true, bio: "Growth at Flutterwave. Ask me about breaking into fintech.", joined: 120 },
  { name: "Delali Agbenyega", email: "delali@example.com", year: 2019, dept: "General Science", company: "Amazon", title: "Software Development Engineer", industry: "Technology", location: "Seattle", verified: true, bio: "Software engineer in Seattle. KNUST computer engineering before that.", joined: 110 },
  { name: "Mohammed Yakubu", email: "mohammed@example.com", year: 2010, dept: "General Arts", company: "Ministry of Foreign Affairs", title: "Foreign Service Officer", industry: "Government", location: "New York", verified: true, bio: "Foreign service officer, currently posted to New York.", joined: 100 },
  { name: "Elikem Dzormeku", email: "elikem@example.com", year: 2021, dept: "General Science", company: "Ashesi University", title: "Student", industry: "Education", location: "Berekuso", verified: true, bio: "Computer science at Ashesi. I run study groups for Ɔdadeɛ on campus.", joined: 95 },
  { name: "Nii Armah Quartey", email: "nii@example.com", year: 2006, dept: "Business", company: "Databank", title: "Portfolio Manager", industry: "Finance", location: "Accra", verified: true, bio: "I manage funds at Databank. Happy to explain the stock market to anyone curious.", joined: 90 },
  { name: "Joseph Boakye", email: "joseph@example.com", year: 2013, dept: "General Science", company: "IBM Research Africa", title: "Research Engineer", industry: "Technology", location: "Nairobi", verified: true, bio: "Machine learning for farming at IBM Research Africa.", joined: 85 },
  { name: "Akosua Darko", email: "akosua@example.com", year: 2017, dept: "General Arts", company: "UNICEF", title: "Programme Officer", industry: "Nonprofit", location: "Tamale", verified: true, bio: "Education programmes in the Northern Region.", joined: 80 },
  { name: "Samuel Opoku", email: "samuel@example.com", year: 2004, dept: "General Science", company: "Ghana Health Service", title: "Public Health Physician", industry: "Health", location: "Kumasi", verified: true, bio: "Public health doctor in Kumasi. I mentor students who want to study medicine.", joined: 75 },
  { name: "Prince Osei", email: "prince@example.com", year: 2022, dept: "General Science", company: "University of Toronto", title: "Engineering Student", industry: "Education", location: "Toronto", verified: true, bio: "Second-year engineering student in Toronto.", joined: 2 },
  { name: "Maame Esi Acquah", email: "maame@example.com", year: 2014, dept: "General Arts", company: "BBC World Service", title: "Producer", industry: "Media", location: "London", verified: true, bio: "Radio producer in London.", joined: 60 },
  { name: "Gideon Kumi", email: "gideon@example.com", year: 2008, dept: "Visual Arts", company: "Kumi Studio", title: "Architect", industry: "Architecture", location: "Accra", verified: true, bio: "I design schools and homes. My studio is in Osu.", joined: 55 },
  { name: "Ruth Ankrah", email: "ruth@example.com", year: 2011, dept: "Home Economics", company: "Nestlé Ghana", title: "Food Scientist", industry: "Manufacturing", location: "Tema", verified: true, bio: "Food scientist in Tema. Home Economics leads to more than people think.", joined: 50 },
  { name: "Benjamin Asamoah", email: "benjamin@example.com", year: 2015, dept: "Business", company: "Goldman Sachs", title: "Associate", industry: "Finance", location: "London", verified: true, bio: "Investment banking associate in London.", joined: 45 },
  { name: "Collins Agyei", email: "collins@example.com", year: 2023, dept: "General Science", company: "KNUST", title: "Student", industry: "Education", location: "Kumasi", verified: false, bio: "First year at KNUST, studying computer engineering.", joined: 1 },
  { name: "Hannah Owusu", email: "hannah@example.com", year: 2018, dept: "General Science", company: "Zipline", title: "Operations Lead", industry: "Logistics", location: "Omenako", verified: true, bio: "I run operations at a drone delivery site. Science class of 2018.", joined: 40 },
];

const studentData = [
  { name: "Daniel Ofori", email: "student@example.com", dept: "General Science", enrolled: 2024, bio: "Science student thinking about engineering. Looking for advice on applying abroad." },
  { name: "Ama Sarpong", email: "ama.sarpong@example.com", dept: "General Arts", enrolled: 2024, bio: "I want to study law." },
  { name: "Kofi Boadu", email: "kofi.boadu@example.com", dept: "Business", enrolled: 2025, bio: "Interested in banking and fintech." },
  { name: "Nhyira Addo", email: "nhyira@example.com", dept: "General Science", enrolled: 2023, bio: "Final year. Medicine is the plan." },
  { name: "Kekeli Avor", email: "kekeli@example.com", dept: "Visual Arts", enrolled: 2024, bio: "I draw a lot and want to get into design." },
  { name: "Abdul-Rahman Saeed", email: "abdul@example.com", dept: "General Science", enrolled: 2025, bio: "Robotics club. Curious about computer science." },
];

async function main() {
  await prisma.postLike.deleteMany();
  await prisma.comment.deleteMany();
  await prisma.socialPost.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.connection.deleteMany();
  await prisma.opportunity.deleteMany();
  await prisma.announcement.deleteMany();
  await prisma.department.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.alumniProfile.deleteMany();
  await prisma.studentProfile.deleteMany();
  await prisma.user.deleteMany();
  await prisma.college.deleteMany();

  const college = await prisma.college.create({
    data: {
      name: "Presbyterian Boys' Senior High School, Legon",
      description:
        "PRESEC is one of Ghana's leading secondary schools, founded in 1938. It has been home to Ɔdadeɛ for generations.",
      location: "Legon, Accra, Ghana",
      establishedYear: 1938,
    },
  });

  for (const name of [
    "General Science",
    "General Arts",
    "Business",
    "Visual Arts",
    "Home Economics",
    "General Agriculture",
  ]) {
    await prisma.department.create({ data: { collegeId: college.id, name } });
  }

  const superAdmin = await prisma.user.create({
    data: {
      fullName: "Kofi Mensah",
      email: "admin@inlumine.presec.edu.gh",
      passwordHash: await hash("Admin123!"),
      role: Role.SUPER_ADMIN,
      phone: "+233 24 000 0001",
      createdAt: daysAgo(420),
    },
  });

  const systemUser = await prisma.user.create({
    data: {
      fullName: "Ama Darko",
      email: "staff@inlumine.presec.edu.gh",
      passwordHash: await hash("Staff123!"),
      role: Role.SYSTEM_USER,
      phone: "+233 24 000 0002",
      createdAt: daysAgo(410),
    },
  });

  // One hash per shared demo password keeps the seed fast
  const alumniHash = await hash("Alumni123!");
  const studentHash = await hash("Student123!");

  // full name -> user id, so the data below can refer to people by name
  const alumni: Record<string, string> = {};
  const students: Record<string, string> = {};
  const id = (name: string) => {
    const found = alumni[name] ?? students[name];
    if (!found) throw new Error(`Seed refers to an unknown person: ${name}`);
    return found;
  };

  for (const a of alumniData) {
    const user = await prisma.user.create({
      data: {
        fullName: a.name,
        email: a.email,
        passwordHash: alumniHash,
        role: Role.COLLEGE_MATE,
        createdAt: daysAgo(a.joined),
        lastLoginAt: daysAgo(Math.min(a.joined, a.joined % 9)),
        alumniProfile: {
          create: {
            graduationYear: a.year,
            department: a.dept,
            currentCompany: a.company,
            jobTitle: a.title,
            industry: a.industry,
            location: a.location,
            bio: a.bio,
            isVerified: a.verified,
            visibility: "ALUMNI_ONLY",
          },
        },
      },
    });
    alumni[a.name] = user.id;
  }
  for (const s of studentData) {
    const user = await prisma.user.create({
      data: {
        fullName: s.name,
        email: s.email,
        passwordHash: studentHash,
        role: Role.STUDENT,
        createdAt: daysAgo(30 + (s.enrolled - 2023) * 20),
        studentProfile: {
          create: {
            department: s.dept,
            enrollmentYear: s.enrolled,
            expectedGraduationYear: s.enrolled + 3,
            bio: s.bio,
          },
        },
      },
    });
    students[s.name] = user.id;
  }

  // Kwabena is the alumni demo account. He has a real network, and Kojo stays unconnected
  // so the demo can send him a request.
  const accepted: [string, string, number][] = [
    ["Kwabena Owusu", "Abena Serwaa", 300],
    ["Selorm Kpodo", "Kwabena Owusu", 200],
    ["Kwabena Owusu", "Edem Agbeko", 190],
    ["Nana Ama Agyeman", "Kwabena Owusu", 160],
    ["Kwabena Owusu", "Esi Quaye", 120],
    ["Delali Agbenyega", "Kwabena Owusu", 90],
    ["Kwabena Owusu", "Joseph Boakye", 60],
    ["Fiifi Arthur", "Kwabena Owusu", 40],
    ["Kwaku Amponsah", "Kwabena Owusu", 12],
    ["Abena Serwaa", "Maame Esi Acquah", 50],
    ["Benjamin Asamoah", "Abena Serwaa", 30],
    ["Yaw Boateng", "Fiifi Arthur", 100],
    ["Akua Nyarko", "Yaw Boateng", 150],
    ["Nana Ama Agyeman", "Nii Armah Quartey", 200],
    ["Akua Nyarko", "Nana Ama Agyeman", 140],
    ["Elikem Dzormeku", "Selorm Kpodo", 70],
    ["Selorm Kpodo", "Delali Agbenyega", 80],
    ["Edem Agbeko", "Joseph Boakye", 75],
    ["Kwesi Ansah", "Samuel Opoku", 110],
    ["Rita Amegashie", "Kwesi Ansah", 95],
    ["Ibrahim Issah", "Michael Nartey", 130],
    ["Kofi Adjei", "Kojo Asante", 120],
    ["Hannah Owusu", "Kojo Asante", 35],
    ["Esi Quaye", "Akua Nyarko", 180],
    ["Adwoa Tetteh", "Maame Esi Acquah", 55],
    ["Ruth Ankrah", "Yaa Frimpong", 45],
    ["Mohammed Yakubu", "Daniel Lamptey", 90],
    ["Kwaku Amponsah", "Kwame Asiedu", 150],
  ];
  const pending: [string, string, number][] = [
    ["Yaw Boateng", "Kwabena Owusu", 1],
    ["Collins Agyei", "Kwabena Owusu", 0],
    ["Afua Badu", "Kwabena Owusu", 2],
    ["Nhyira Addo", "Samuel Opoku", 3],
  ];
  await prisma.connection.createMany({
    data: [
      ...accepted.map(([a, b, d]) => ({ requesterId: id(a), recipientId: id(b), status: "ACCEPTED" as const, createdAt: daysAgo(d) })),
      ...pending.map(([a, b, d]) => ({ requesterId: id(a), recipientId: id(b), status: "PENDING" as const, createdAt: daysAgo(d, 3) })),
    ],
  });

  const opportunities: {
    by: string;
    type: OpportunityType;
    title: string;
    description: string;
    company: string;
    location: string;
    department?: string;
    deadline?: number; // days from now
    status: OpportunityStatus;
    posted: number; // days ago
  }[] = [
    { by: "Kwabena Owusu", type: "JOB", title: "Backend Software Engineer", description: "Our Accra team is hiring a backend engineer. 3 or more years with Node.js, Go or Python. I'm happy to refer any Ɔdadeɛ who applies.", company: "Google Ghana", location: "Accra", department: "General Science", deadline: 30, status: "APPROVED", posted: 9 },
    { by: "Nana Ama Agyeman", type: "JOB", title: "Data Analyst", description: "Two analyst roles on the data team. You should be comfortable with SQL and Excel. Python is a plus. Recent graduates are welcome.", company: "Ecobank Ghana", location: "Accra", department: "General Science", deadline: 21, status: "APPROVED", posted: 1 },
    { by: "Esi Quaye", type: "JOB", title: "Graduate Trainee, Audit", description: "Our graduate programme takes first-class and second-class upper graduates from any discipline. Training for the ICAG exams is paid for.", company: "KPMG Ghana", location: "Accra", department: "Business", deadline: 45, status: "APPROVED", posted: 4 },
    { by: "Selorm Kpodo", type: "JOB", title: "Android Engineer", description: "Kotlin, Jetpack Compose and a love for fast, simple apps. You'll work on payments used by millions of people.", company: "Hubtel", location: "Accra", deadline: 14, status: "APPROVED", posted: 6 },
    { by: "Hannah Owusu", type: "JOB", title: "Operations Associate", description: "Help run a busy drone delivery site. Good for science graduates who like logistics and fieldwork.", company: "Zipline", location: "Omenako", deadline: 28, status: "APPROVED", posted: 11 },
    { by: "Kofi Adjei", type: "JOB", title: "Field Agronomist", description: "Work with farmers in the Ashanti Region on yields and soil health. Agric or General Science background.", company: "Ghana Cocoa Board", location: "Kumasi", department: "General Agriculture", deadline: 35, status: "PENDING", posted: 0 },
    { by: "Abena Serwaa", type: "INTERNSHIP", title: "Summer Consulting Internship", description: "Deloitte Ghana is taking applications from current students and recent graduates. Ten weeks, paid.", company: "Deloitte", location: "Accra", department: "Business", deadline: 40, status: "APPROVED", posted: 14 },
    { by: "Edem Agbeko", type: "INTERNSHIP", title: "Software Engineering Internship", description: "Twelve weeks on a product team at the Africa Development Centre. Open to university students in their second year or above.", company: "Microsoft", location: "Nairobi", deadline: 20, status: "APPROVED", posted: 8 },
    { by: "Joseph Boakye", type: "INTERNSHIP", title: "Summer Research Internship", description: "Machine learning for crop monitoring. You'll work with satellite images and field data. Python required.", company: "IBM Research Africa", location: "Nairobi", deadline: 33, status: "APPROVED", posted: 19 },
    { by: "Maame Esi Acquah", type: "INTERNSHIP", title: "Newsroom Internship", description: "Six months with our Africa desk. Good writing matters more than your degree.", company: "BBC World Service", location: "London", deadline: 50, status: "PENDING", posted: 1 },
    { by: "Daniel Lamptey", type: "INTERNSHIP", title: "Legal Internship", description: "Two places this summer for law students. You'll sit in on client meetings and draft contracts.", company: "Lamptey & Co.", location: "Accra", department: "General Arts", deadline: -5, status: "CLOSED", posted: 70 },
    { by: "Kojo Asante", type: "MENTORSHIP", title: "Entrepreneurship mentorship", description: "Monthly sessions for Ɔdadeɛ interested in starting their own business in Ghana.", company: "Kojo Asante Ventures", location: "Kumasi", status: "PENDING", posted: 2 },
    { by: "Samuel Opoku", type: "MENTORSHIP", title: "Studying medicine", description: "For students thinking about medicine. We talk about the WASSCE grades you need, university options and what the first years are like.", company: "Ghana Health Service", location: "Online", department: "General Science", status: "APPROVED", posted: 16 },
    { by: "Kwaku Amponsah", type: "MENTORSHIP", title: "Applying to universities abroad", description: "A monthly call on SATs, essays, financial aid and visas. Bring your questions.", company: "Massachusetts Institute of Technology", location: "Online", status: "APPROVED", posted: 5 },
    { by: "Ama Darko", type: "EVENT", title: "Career fair: banking, tech, health and law", description: "Alumni will meet final-year students in the assembly hall. Sign up to host a table or to attend.", company: "PRESEC Old Students' Association", location: "Legon", deadline: 75, status: "APPROVED", posted: 10 },
    { by: "Delali Agbenyega", type: "EVENT", title: "Webinar: getting started with data science", description: "An hour on Python, the first projects to try and how to find internships. Open to students and alumni.", company: "InLumine", location: "Online", deadline: 10, status: "APPROVED", posted: 3 },
    { by: "Yaa Frimpong", type: "EVENT", title: "Class of 2018 reunion dinner", description: "Dinner and a short tour of the school. Partners welcome. Dress code is smart casual.", company: "Class of 2018", location: "Accra", deadline: 24, status: "APPROVED", posted: 7 },
  ];
  const posters: Record<string, string> = { "Ama Darko": systemUser.id };
  await prisma.opportunity.createMany({
    data: opportunities.map((o) => ({
      postedBy: posters[o.by] ?? id(o.by),
      type: o.type,
      title: o.title,
      description: o.description,
      company: o.company,
      location: o.location,
      department: o.department,
      deadline: o.deadline === undefined ? null : daysFromNow(o.deadline),
      status: o.status,
      createdAt: daysAgo(o.posted, 2),
    })),
  });

  await prisma.announcement.createMany({
    data: [
      {
        collegeId: college.id,
        title: "Homecoming 2027: save the date",
        content: "Homecoming weekend runs 13 to 15 August 2027 on the Legon campus. Registration opens in May, and class reps will share plans for each year group.",
        postedBy: systemUser.id,
        createdAt: daysAgo(2),
      },
      {
        collegeId: college.id,
        title: "Mentorship circles are open",
        content: "Students can now ask for a mentor from the directory. Alumni who want to mentor can say so on their profile.",
        postedBy: superAdmin.id,
        createdAt: daysAgo(6),
      },
      {
        collegeId: college.id,
        title: "Career fair in February",
        content: "Alumni from banking, tech, health and law will meet final-year students on campus. Sign up on the opportunities board.",
        postedBy: systemUser.id,
        createdAt: daysAgo(12),
      },
      {
        collegeId: college.id,
        title: "Faster alumni verification",
        content: "Admins now check new alumni profiles within two days. Add your class year and department so we can match your record.",
        postedBy: superAdmin.id,
        createdAt: daysAgo(20),
      },
      {
        collegeId: college.id,
        title: "New InLumine platform launch",
        content: "PRESEC alumni can now connect, share opportunities and stay in touch through InLumine, our alumni network.",
        postedBy: superAdmin.id,
        createdAt: daysAgo(45),
      },
    ],
  });

  // The feed, newest last in this list. Each post has its comments and the people who liked it.
  const posts: { by: string; content: string; ago: [number, number]; visibility?: "PUBLIC" | "ALUMNI_ONLY"; comments: [string, string][]; likes: string[] }[] = [
    {
      by: "Kojo Asante",
      content: "Just opened a new office in Kumasi. Always happy to connect with fellow PRESEC entrepreneurs.",
      ago: [16, 5],
      visibility: "ALUMNI_ONLY",
      comments: [["Kofi Adjei", "Congrats Kojo. Coming by when I'm next in Adum."], ["Hannah Owusu", "Well done. Next stop Tamale?"]],
      likes: ["Kofi Adjei", "Hannah Owusu", "Yaw Boateng", "Akua Nyarko", "Gideon Kumi", "Fiifi Arthur"],
    },
    {
      by: "Kwabena Owusu",
      content: "Great seeing so many Ɔdadeɛ at homecoming in August. Who's coming back next year?",
      ago: [12, 3],
      comments: [["Abena Serwaa", "Was there. Already looking forward to next year."], ["Yaa Frimpong", "Count me in. The dinner will be even better."], ["Selorm Kpodo", "Booking my flight early this time."]],
      likes: ["Abena Serwaa", "Yaw Boateng", "Selorm Kpodo", "Yaa Frimpong", "Esi Quaye", "Edem Agbeko", "Nana Ama Agyeman", "Delali Agbenyega"],
    },
    {
      by: "Samuel Opoku",
      content: "For the final years: sleep beats a third cup of coffee. Good luck with your mocks.",
      ago: [9, 1],
      comments: [["Nhyira Addo", "Needed this, thank you Doc."]],
      likes: ["Nhyira Addo", "Kwesi Ansah", "Rita Amegashie", "Efua Adom", "Daniel Ofori"],
    },
    {
      by: "Selorm Kpodo",
      content: "We're running a free Android workshop for students on Saturday at our office. Details are on the opportunities board.",
      ago: [6, 4],
      comments: [["Abdul-Rahman Saeed", "Can first years come?"], ["Selorm Kpodo", "Yes. Bring a laptop if you have one."]],
      likes: ["Abdul-Rahman Saeed", "Elikem Dzormeku", "Kwabena Owusu", "Delali Agbenyega"],
    },
    {
      by: "Kwaku Amponsah",
      content: "Passed my qualifying exams this week. If you're applying for PhDs in the US, I'm happy to share my notes.",
      ago: [4, 2],
      comments: [["Kwame Asiedu", "Proud of you. Back to Legon for a seminar soon?"], ["Prince Osei", "Would love the notes. Sending you a message."]],
      likes: ["Kwame Asiedu", "Kwabena Owusu", "Prince Osei", "Collins Agyei", "Daniel Ofori", "Joseph Boakye", "Delali Agbenyega"],
    },
    {
      by: "Nana Ama Agyeman",
      content: "We're hiring two data analysts. If you're a recent graduate who likes SQL, apply through the opportunities board or send me a message.",
      ago: [1, 6],
      comments: [["Fiifi Arthur", "Sharing with my team."]],
      likes: ["Fiifi Arthur", "Nii Armah Quartey", "Akua Nyarko", "Benjamin Asamoah"],
    },
    {
      by: "Daniel Ofori",
      content: "Thanks to everyone who answered my questions about engineering. I'm applying to KNUST and a few schools abroad this year.",
      ago: [0, 5],
      comments: [["Edem Agbeko", "Good luck Daniel. Ask if you want someone to read your essays."]],
      likes: ["Edem Agbeko", "Kwaku Amponsah", "Collins Agyei"],
    },
  ];
  for (const p of posts) {
    const post = await prisma.socialPost.create({
      data: {
        authorId: id(p.by),
        content: p.content,
        visibility: p.visibility ?? "PUBLIC",
        createdAt: daysAgo(p.ago[0], p.ago[1]),
      },
    });
    for (const [i, [by, content]] of p.comments.entries()) {
      await prisma.comment.create({
        data: { postId: post.id, authorId: id(by), content, createdAt: daysAgo(p.ago[0], Math.max(0, p.ago[1] - 1 - i)) },
      });
    }
    await prisma.postLike.createMany({ data: p.likes.map((by) => ({ postId: post.id, userId: id(by) })) });
  }

  const notifications: { to: string; type: NotificationType; message: string; link: string; read: boolean; ago: [number, number] }[] = [
    { to: "Kwabena Owusu", type: "CONNECTION_REQUEST", message: "Collins Agyei wants to connect", link: "/connections", read: false, ago: [0, 3] },
    { to: "Kwabena Owusu", type: "CONNECTION_REQUEST", message: "Yaw Boateng wants to connect", link: "/connections", read: false, ago: [1, 3] },
    { to: "Kwabena Owusu", type: "OPPORTUNITY", message: "New opportunity: Data Analyst at Ecobank Ghana", link: "/opportunities", read: false, ago: [1, 2] },
    { to: "Kwabena Owusu", type: "CONNECTION_REQUEST", message: "Afua Badu wants to connect", link: "/connections", read: false, ago: [2, 3] },
    { to: "Kwabena Owusu", type: "SOCIAL", message: "Abena Serwaa commented on your post", link: "/social", read: true, ago: [12, 2] },
    { to: "Kwabena Owusu", type: "ANNOUNCEMENT", message: "Homecoming 2027 dates are out", link: "/college", read: true, ago: [2, 0] },
    { to: "Daniel Ofori", type: "SOCIAL", message: "Edem Agbeko commented on your post", link: "/social", read: false, ago: [0, 4] },
    { to: "Daniel Ofori", type: "OPPORTUNITY", message: "New mentorship: Applying to universities abroad", link: "/opportunities", read: false, ago: [5, 1] },
  ];
  await prisma.notification.createMany({
    data: notifications.map((n) => ({
      userId: id(n.to),
      type: n.type,
      message: n.message,
      link: n.link,
      isRead: n.read,
      createdAt: daysAgo(n.ago[0], n.ago[1]),
    })),
  });

  const audit: { by: string; action: string; targetType: string; ago: number }[] = [
    { by: "admin", action: "SEED_DATABASE", targetType: "System", ago: 46 },
    { by: "admin", action: "POST_ANNOUNCEMENT", targetType: "Announcement", ago: 45 },
    { by: "staff", action: "VERIFY_ALUMNI", targetType: "AlumniProfile", ago: 30 },
    { by: "admin", action: "POST_ANNOUNCEMENT", targetType: "Announcement", ago: 20 },
    { by: "staff", action: "APPROVE_OPPORTUNITY", targetType: "Opportunity", ago: 19 },
    { by: "staff", action: "APPROVE_OPPORTUNITY", targetType: "Opportunity", ago: 14 },
    { by: "staff", action: "POST_ANNOUNCEMENT", targetType: "Announcement", ago: 12 },
    { by: "admin", action: "VERIFY_ALUMNI", targetType: "AlumniProfile", ago: 8 },
    { by: "staff", action: "APPROVE_OPPORTUNITY", targetType: "Opportunity", ago: 4 },
    { by: "staff", action: "POST_ANNOUNCEMENT", targetType: "Announcement", ago: 2 },
    { by: "admin", action: "APPROVE_OPPORTUNITY", targetType: "Opportunity", ago: 1 },
  ];
  await prisma.auditLog.createMany({
    data: audit.map((a) => ({
      actorId: a.by === "admin" ? superAdmin.id : systemUser.id,
      action: a.action,
      targetType: a.targetType,
      targetId: "seed",
      createdAt: daysAgo(a.ago, 1),
    })),
  });

  console.log(`Seed complete: ${alumniData.length} alumni, ${studentData.length} students, ${opportunities.length} opportunities, ${posts.length} posts.`);
  console.log("\nDemo accounts:");
  console.log("  Super Admin:  admin@inlumine.presec.edu.gh / Admin123!");
  console.log("  System User:  staff@inlumine.presec.edu.gh / Staff123!");
  console.log("  Alumni:       kwabena@example.com / Alumni123!");
  console.log("  Student:      student@example.com / Student123!");
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
