-- Sample data loaded once, only into a brand-new database (PRAGMA user_version = 0).
-- All people and emails are fictional. No staff accounts or passwords are seeded:
-- create one locally with `npm run create-staff`.

INSERT INTO requests (requester_name, email, location, category, description, status) VALUES
  ('Sara Adel',    'sara.adel@msa.edu.eg',    'Building A, Room 204',   'furniture',  'Two chairs in the second row have broken legs and are unsafe to sit on.', 'Pending'),
  ('Omar Khaled',  'omar.khaled@msa.edu.eg',  'Library, ground floor',  'electrical', 'The ceiling lights above the study tables keep flickering all afternoon.',  'In Progress'),
  ('Nour Hassan',  'nour.hassan@msa.edu.eg',  'Building C, 1st floor WC','plumbing',  'The sink tap does not close fully and water is leaking onto the floor.',    'Pending'),
  ('Youssef Ali',  'youssef.ali@msa.edu.eg',  'Engineering Lab 3',      'internet',   'Wi-Fi drops every few minutes, so the lab computers cannot reach Moodle.',   'Resolved'),
  ('Mariam Fathy', 'mariam.fathy@msa.edu.eg', 'Cafeteria',              'electrical', 'Three power sockets near the windows are not working for laptops.',         'Pending'),
  ('Karim Samir',  'karim.samir@msa.edu.eg',  'Building B, Room 110',   'furniture',  'The whiteboard is loose from the wall and moves when someone writes.',       'Resolved');

INSERT INTO status_history (request_id, from_status, to_status, changed_by) VALUES
  (2, 'Pending', 'In Progress', 'seed'),
  (4, 'Pending', 'In Progress', 'seed'),
  (4, 'In Progress', 'Resolved', 'seed'),
  (6, 'Pending', 'In Progress', 'seed'),
  (6, 'In Progress', 'Resolved', 'seed');
