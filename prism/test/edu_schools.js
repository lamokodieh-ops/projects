// School names for the education zoo (test/edu_zoo.html): a long, alphabetical list like the ones job sites search,
// with the names that trip a matcher up — Harvard's own graduate schools, a high school called "Harvard-Westlake",
// and look-alikes (Howard, Harding, Harvey Mudd, Haverford, Hartwick, Hartford).
window.EDU_SCHOOLS = [
  'A.T. Still University', 'Abilene Christian University', 'Adelphi University', 'Agnes Scott College', 'Alabama A&M University',
  'Albion College', 'Alfred University', 'Allegheny College', 'American University', 'Amherst College', 'Appalachian State University',
  'Arizona State University', 'Ashesi University', 'Auburn University', 'Babson College', 'Bard College', 'Barnard College',
  'Bates College', 'Baylor University', 'Bentley University', 'Berklee College of Music', 'Binghamton University',
  'Boston College', 'Boston University', 'Bowdoin College', 'Brandeis University', 'Brigham Young University', 'Brown University',
  'Bryn Mawr College', 'Bucknell University', 'California Institute of Technology', 'Carleton College', 'Carnegie Mellon University',
  'Case Western Reserve University', 'Claremont McKenna College', 'Clemson University', 'Colby College', 'Colgate University',
  'College of William & Mary', 'Colorado College', 'Columbia College Chicago', 'Columbia University', 'Cornell University',
  'Dartmouth College', 'Davidson College', 'Drexel University', 'Duke University', 'Emory University', 'Florida State University',
  'Fordham University', 'George Washington University', 'Georgetown University', 'Georgia Institute of Technology', 'Grinnell College',
  'Hamilton College', 'Hampton University', 'Harding University', 'Hardin-Simmons University', 'Hartwick College',
  'Harvard Business School', 'Harvard College', 'Harvard Divinity School', 'Harvard Extension School', 'Harvard Graduate School of Design',
  'Harvard Graduate School of Education', 'Harvard Kennedy School', 'Harvard Law School', 'Harvard Medical School', 'Harvard Summer School',
  'Harvard T.H. Chan School of Public Health', 'Harvard University', 'Harvard-Westlake School', 'Harvey Mudd College', 'Haverford College',
  'Howard University', 'Indiana University Bloomington', 'Johns Hopkins University', 'Kenyon College',
  'Kwame Nkrumah University of Science and Technology', 'Lafayette College', 'Lehigh University', 'Macalester College',
  'Massachusetts Institute of Technology', 'Michigan State University', 'Middlebury College', 'Morehouse College', 'New York University',
  'Northeastern University', 'Northwestern University', 'Oberlin College', 'Ohio State University', 'Pennsylvania State University',
  'Pomona College', 'Princeton University', 'Purdue University', 'Rice University', 'Rutgers University', 'Smith College',
  'Spelman College', 'Stanford University', 'Swarthmore College', 'Syracuse University', 'Texas A&M University', 'Tufts University',
  'Tulane University', 'University of California, Berkeley', 'University of California, Los Angeles', 'University of Chicago',
  'University of Ghana', 'University of Hartford', 'University of Michigan', 'University of Pennsylvania',
  'University of Southern California', 'University of Texas at Austin', 'University of Virginia', 'Vanderbilt University',
  'Vassar College', 'Wake Forest University', 'Washington University in St. Louis', 'Wellesley College', 'Wesleyan University',
  'Williams College', 'Yale University'
];
// the same list on a site whose school list has no "Harvard University" entry — only Harvard College and Harvard's grad schools
window.EDU_SCHOOLS_NO_HU = window.EDU_SCHOOLS.filter(s => s !== 'Harvard University');
